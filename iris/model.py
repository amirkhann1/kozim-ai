"""Iris model wrapper: v7 ConvNeXt-Tiny, exact training preprocessing, hflip TTA, Grad-CAM, quality heuristic."""
from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

import cv2
import numpy as np
import torch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from fundus_common import CLASSES, IMAGENET_MEAN, IMAGENET_STD, fov_crop_square  # noqa: E402
from train_fundus_v7 import build_model  # noqa: E402

NAMES = {
    "normal": "Норма",
    "dr": "Диабетическая ретинопатия",
    "dr_referable": "ДР, требующая направления",
    "glaucoma": "Глаукома",
    "myopia_pathologic": "Патологическая миопия",
    "amd": "Возрастная макулярная дегенерация",
    "drusen": "Друзы",
    "vascular_occlusion": "Окклюзия вен сетчатки",
    "retinitis": "Ретинит",
}
NOTES = {
    "dr_referable": "Умеренная непролиферативная ДР или тяжелее",
    "glaucoma": "Признаки глаукоматозной оптической нейропатии",
    "normal": "Признаков болезней не найдено",
}


def find_run() -> Path:
    runs = sorted((ROOT / "runs" / "fundus_multidisease").glob("v7_*/best_ema.pt"),
                  key=lambda p: p.stat().st_mtime, reverse=True)
    for p in runs:
        if (p.parent / "thresholds.json").exists():
            return p.parent
    raise SystemExit("No evaluated v7 run found (needs best_ema.pt + thresholds.json). Run train_v7.bat first.")


# ----------------------------------------------------------------------------- model
class Analyzer:
    def __init__(self, run: Path):
        self.run = run
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        ck = torch.load(run / "best_ema.pt", map_location="cpu", weights_only=False)
        self.size = ck.get("size", 448)
        self.classes = ck.get("classes", CLASSES)
        self.model = build_model(False)
        self.model.load_state_dict(ck["model"])
        self.model = self.model.to(self.device).eval()
        self.thr = json.loads((run / "thresholds.json").read_text())
        self.meta = {"run": run.name, "epoch": ck.get("epoch"), "val_macro_auc": ck.get("val_macro_auc"),
                     "device": torch.cuda.get_device_name(0) if self.device.type == "cuda" else "CPU"}
        report = run / "metrics_summary.json"
        if report.exists():
            self.meta["metrics"] = json.loads(report.read_text())
        self.mean = torch.tensor(IMAGENET_MEAN).view(1, 3, 1, 1)
        self.std = torch.tensor(IMAGENET_STD).view(1, 3, 1, 1)

    @staticmethod
    def fov(img_bgr: np.ndarray):
        """Exactly the training crop (fov_crop_square) + a check that the photo looks like a fundus disc."""
        view = fov_crop_square(img_bgr, 512)
        # training images were cached as JPEG q95 -> apply the same round-trip so scores match the evaluation
        view = cv2.imdecode(cv2.imencode(".jpg", view, [cv2.IMWRITE_JPEG_QUALITY, 95])[1], cv2.IMREAD_COLOR)
        h, w = img_bgr.shape[:2]
        s = min(1.0, 512 / max(h, w))
        small = cv2.resize(img_bgr, (max(1, int(w * s)), max(1, int(h * s))), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        thr = max(10, int(np.percentile(gray, 5)) + 8)
        mask = cv2.morphologyEx((gray > thr).astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
        n, _, stats, _ = cv2.connectedComponentsWithStats(mask, 8)
        found = False
        if n > 1:
            i = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
            x, y, bw, bh, area = stats[i]
            # fundus field of view: a filled disc (area/bbox ~0.785) or a disc clipped by the frame (up to 1.0)
            found = bw * bh > 0.15 * mask.size and 0.6 < area / (bw * bh) <= 1.0 and 0.6 < bw / max(bh, 1) < 1.7
        return view, found

    def tensor(self, img512_bgr: np.ndarray) -> torch.Tensor:
        from PIL import Image  # same resize as training (torchvision Resize on PIL = antialiased bilinear)
        pil = Image.fromarray(cv2.cvtColor(img512_bgr, cv2.COLOR_BGR2RGB)).resize((self.size, self.size), Image.BILINEAR)
        t = torch.from_numpy(np.asarray(pil).copy()).permute(2, 0, 1).float().unsqueeze(0) / 255.0
        return (t - self.mean) / self.std

    @torch.no_grad()
    def predict(self, t: torch.Tensor) -> np.ndarray:
        x = torch.cat([t, torch.flip(t, dims=[3])]).to(self.device)
        amp = self.device.type == "cuda"
        with torch.autocast("cuda", dtype=torch.bfloat16, enabled=amp):
            p = torch.sigmoid(self.model(x).float()).mean(0)
        return p.cpu().numpy()

    @staticmethod
    def fov_mask(view_bgr: np.ndarray) -> np.ndarray:
        gray = cv2.cvtColor(view_bgr, cv2.COLOR_BGR2GRAY)
        m = (gray > max(10, int(np.percentile(gray, 5)) + 8)).astype(np.uint8)
        m = cv2.erode(cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((7, 7), np.uint8)), np.ones((9, 9), np.uint8))
        return m.astype(bool)

    def gradcam(self, t: torch.Tensor, k: int, mask: np.ndarray | None = None) -> np.ndarray:
        feats = {}
        layer = self.model.features[-1]
        h = layer.register_forward_hook(lambda m, i, o: feats.__setitem__("a", o))
        try:
            x = t.to(self.device).requires_grad_(False)
            self.model.zero_grad(set_to_none=True)
            with torch.enable_grad():
                logits = self.model(x)
                a = feats["a"]
                g = torch.autograd.grad(logits[0, k], a)[0]
            w = g.mean(dim=(2, 3), keepdim=True)
            cam = torch.relu((w * a).sum(1))[0].detach().float().cpu().numpy()
        finally:
            h.remove()
        cam = cv2.resize(cam, (512, 512), interpolation=cv2.INTER_CUBIC)
        cam = np.clip(cam, 0, None)
        if mask is not None:  # normalise inside the eye only; attention on the black frame is not shown
            cam = np.where(mask, cam, 0)
        return cam / cam.max() if cam.max() > 0 else cam


def png_data_url(img: np.ndarray) -> str:
    ok, buf = cv2.imencode(".png", img)
    return "data:image/png;base64," + base64.b64encode(buf.tobytes()).decode()


def jpg_data_url(img: np.ndarray) -> str:
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 92])
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode()


def heat_overlay(cam: np.ndarray) -> np.ndarray:
    """Transparent PNG: teal (weak) -> amber -> coral (strong); outside the disc fully transparent."""
    c = np.clip((cam - 0.25) / 0.75, 0, 1)
    stops = np.array([[154, 165, 31], [43, 154, 217], [76, 96, 232]], np.float32)  # BGR teal, amber, coral
    idx = np.clip(c * 2, 0, 1.999)
    lo = np.floor(idx).astype(int)
    frac = (idx - lo)[..., None]
    col = stops[lo] * (1 - frac) + stops[np.minimum(lo + 1, 2)] * frac
    alpha = (np.power(c, 1.3) * 200).astype(np.uint8)
    return np.dstack([col.astype(np.uint8), alpha])




NAMES_EN = {
    "normal": "Normal",
    "dr": "Diabetic retinopathy",
    "dr_referable": "Referable diabetic retinopathy",
    "glaucoma": "Glaucoma",
    "myopia_pathologic": "Pathologic myopia",
    "amd": "Age-related macular degeneration",
    "drusen": "Drusen",
    "vascular_occlusion": "Retinal vein occlusion",
    "retinitis": "Retinitis",
}


def quality(view_bgr: np.ndarray, fov_found: bool) -> dict:
    """Heuristic image-quality index 0-100 from focus, exposure and field of view (not a trained model)."""
    mask = Analyzer.fov_mask(view_bgr)
    if mask.sum() < 1000:
        return {"score": 0, "sharpness": 0.0, "brightness": 0.0, "fov": False, "label": "poor"}
    g = view_bgr[..., 1]
    lap = cv2.Laplacian(cv2.GaussianBlur(g, (3, 3), 0), cv2.CV_64F)
    sharp = float(lap[mask].var())
    bright = float(g[mask].mean())
    s_sharp = float(np.clip((np.log10(max(sharp, 1e-3)) - 0.2) / 0.55, 0, 1))   # 512px view: ~1.6 -> 0, >=5.6 -> 1
    if bright < 40:
        s_bright = float(np.clip((bright - 15) / 25, 0, 1))                        # too dark
    elif bright > 170:
        s_bright = float(np.clip((230 - bright) / 60, 0, 1))                       # overexposed
    else:
        s_bright = 1.0
    score = int(round(100 * (0.6 * s_sharp + 0.4 * s_bright)))
    if not fov_found:
        score = min(score, 25)
    label = "good" if score >= 75 else ("fair" if score >= 50 else "poor")
    return {"score": score, "sharpness": round(sharp, 1), "brightness": round(bright, 1), "fov": bool(fov_found),
            "label": label}


def analyze_image(an: "Analyzer", img_bgr: np.ndarray) -> dict:
    view, found = an.fov(img_bgr)
    t = an.tensor(view)
    p = an.predict(t)
    results = []
    for k, c in enumerate(an.classes):
        thr = float(an.thr[c])
        results.append({"key": c, "name": NAMES[c], "name_en": NAMES_EN[c], "note": NOTES.get(c, ""),
                        "prob": float(p[k]), "threshold": thr, "detected": bool(p[k] >= thr)})
    findings = [r["key"] for r in results if r["detected"] and r["key"] != "normal"]
    normal = bool(not findings and results[CLASSES.index("normal")]["detected"])
    return {"view": view, "tensor": t, "fov_found": bool(found), "results": results, "findings": findings,
            "normal": normal, "quality": quality(view, found)}


def cam_png(an: "Analyzer", view_bgr: np.ndarray, cls: str) -> bytes:
    t = an.tensor(view_bgr)
    m = an.gradcam(t, an.classes.index(cls), an.fov_mask(view_bgr))
    ok, buf = cv2.imencode(".png", heat_overlay(m))
    return buf.tobytes()
