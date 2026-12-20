#!/usr/bin/env python3
"""Unified research inference engine for the trained Kozim AI models."""

from __future__ import annotations

import argparse
import base64
import io
import json
import threading
from pathlib import Path
from typing import Any

import numpy as np
import torch
from PIL import Image, ImageFilter, ImageStat
from torch import nn
from torchvision.models import efficientnet_b0, resnet18
from torchvision.transforms import v2


ROOT = Path(__file__).resolve().parents[1]
IMAGENET_MEAN = [0.485, 0.456, 0.406]
IMAGENET_STD = [0.229, 0.224, 0.225]

MODEL_PATHS = {
    "glaucoma": ROOT / "runs/hygd_glaucoma/baseline_v1/best_model.pt",
    "fundus_multidisease": ROOT
    / "runs/fundus_multidisease/v3_idrid_finetune/best_model.pt",
    "fundus_dr": ROOT / "runs/fundus_dr/v4_efficientnet_b0_restart/best_model.pt",
    "keratoconus": ROOT / "runs/cornorb_keratoconus/baseline_v1/best_model.pt",
    "corneal_opacity": ROOT / "runs/mcoa_opacity_oct/baseline_v1/best_model.pt",
    "uwf_retinal_disease": ROOT
    / "runs/ouwf_retinal_disease/baseline_v1/best_model.pt",
    "amd": ROOT / "runs/octdl_amd/baseline_v1/best_model.pt",
    "dme": ROOT / "runs/octdl_dme/baseline_v1/best_model.pt",
    "erm": ROOT / "runs/octdl_erm/baseline_v1/best_model.pt",
    "rvo": ROOT / "runs/octdl_rvo/baseline_v1/best_model.pt",
    "vid": ROOT
    / "runs/octdl_vid/baseline_v3_highres_sensitivity/best_model.pt",
    "hsk": ROOT / "runs/ik_hsk_infectious/slid_transfer_v1/best_model.pt",
}

FUNDUS_DR_ENSEMBLE_PATH = ROOT / "runs/fundus_dr/v4_ensemble/ensemble.json"
MODEL_PATHS["fundus_selected_v5"] = (
    ROOT / "runs/fundus_multidisease/v5_mmrdr_20260910/best_model.pt"
)
FUNDUS_V5_TARGETS = frozenset({"diabetic_retinopathy", "glaucoma"})
MODEL_PATHS["fundus_myopia_v6"] = ROOT / "runs/fundus_multidisease/v6_targeted_20260914/best_model.pt"
FUNDUS_V6_TARGETS = frozenset({"myopia"})

DISPLAY_NAMES = {
    "glaucoma": "Признаки глаукоматозной оптической нейропатии",
    "diabetic_retinopathy": "Диабетическая ретинопатия",
    "keratoconus": "Кератоконус",
    "corneal_opacity": "Помутнение роговицы",
    "amd": "Возрастная макулярная дегенерация",
    "dme": "Диабетический макулярный отёк",
    "erm": "Эпиретинальная мембрана",
    "rvo": "Окклюзия вен сетчатки",
    "vid": "Патология витреомакулярного интерфейса",
    "hsk": "Герпетический кератит среди инфекционных кератитов",
    "retinal_vascular_abnormality": "Сосудистые изменения сетчатки",
    "drusen": "Друзы сетчатки",
    "retinitis": "Признаки ретинита",
    "myopia": "Миопические изменения глазного дна",
    "epiretinal_membrane": "Эпиретинальная мембрана",
    "laser_photocoagulation": "Следы лазерной коагуляции сетчатки",
    "cystoid_macular_edema": "Кистозный макулярный отёк",
}

UWF_DISPLAY_NAMES = {
    "none": "Патология не определена",
    "amd": "Возрастная макулярная дегенерация",
    "diabetic_retinopathy": "Диабетическая ретинопатия",
    "pathological_myopia": "Патологическая миопия",
    "retinal_detachment": "Отслойка сетчатки",
    "retinal_vein_occlusion": "Окклюзия вен сетчатки",
    "uveitis": "Увеит",
}

STUDY_LABELS = {
    "fundus_color": "Цветная фотография глазного дна",
    "fundus_mono": "Монохромная фотография глазного дна",
    "fundus_uwf": "Ультраширокопольный снимок глазного дна",
    "retinal_oct": "ОКТ сетчатки",
    "anterior_oct": "ОКТ переднего отрезка",
    "slit_lamp": "Снимок щелевой лампы",
    "corneal_topography": "Карты топографии роговицы",
}

STUDY_MODELS = {
    "fundus_color": ["fundus_multidisease", "fundus_selected_v5", "fundus_myopia_v6"],
    "fundus_mono": ["fundus_multidisease", "fundus_selected_v5", "fundus_myopia_v6"],
    "fundus_uwf": ["uwf_retinal_disease"],
    "retinal_oct": ["amd", "dme", "erm", "rvo", "vid"],
    "anterior_oct": ["corneal_opacity"],
    "slit_lamp": ["hsk"],
    "corneal_topography": ["keratoconus"],
}


def select_device(requested: str = "auto") -> torch.device:
    if requested == "mps":
        if not torch.backends.mps.is_available():
            raise RuntimeError("Metal (MPS) недоступен.")
        return torch.device("mps")
    if requested == "auto" and torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


def technical_quality(image: Image.Image) -> dict[str, Any]:
    """Fast technical checks; this is not a clinical gradability model."""
    rgb = image.convert("RGB")
    width, height = rgb.size
    center = rgb.crop(
        (
            int(width * 0.08),
            int(height * 0.08),
            max(int(width * 0.92), 1),
            max(int(height * 0.92), 1),
        )
    )
    center.thumbnail((512, 512), Image.Resampling.LANCZOS)
    gray = center.convert("L")
    statistics = ImageStat.Stat(gray)
    brightness = float(statistics.mean[0])
    contrast = float(statistics.stddev[0])
    edge_stat = ImageStat.Stat(gray.filter(ImageFilter.FIND_EDGES))
    edge_variation = float(edge_stat.var[0])
    warnings: list[str] = []
    if min(width, height) < 256:
        warnings.append("Низкое разрешение снимка")
    if brightness < 25:
        warnings.append("Снимок слишком тёмный")
    elif brightness > 235:
        warnings.append("Снимок пересвечен")
    if contrast < 14:
        warnings.append("Низкий контраст")
    if edge_variation < 45:
        warnings.append("Возможна сильная нерезкость")
    return {
        "status": "warning" if warnings else "pass",
        "warnings": warnings,
        "width": width,
        "height": height,
        "brightness": round(brightness, 1),
        "contrast": round(contrast, 1),
        "edge_variation": round(edge_variation, 1),
        "scope": "technical_only_not_clinical_gradability",
    }


def suggest_study_type(image: Image.Image) -> dict[str, Any]:
    """Conservative heuristic: uncertain appearances require user confirmation."""
    rgb = image.convert("RGB")
    width, height = rgb.size
    thumb = rgb.copy()
    thumb.thumbnail((384, 384), Image.Resampling.LANCZOS)
    array = np.asarray(thumb, dtype=np.uint8)
    gray = np.asarray(thumb.convert("L"), dtype=np.uint8)
    saturation = np.asarray(thumb.convert("HSV"), dtype=np.uint8)[..., 1]
    mean_saturation = float(saturation.mean() / 255.0)
    black_fraction = float((gray < 18).mean())
    aspect = width / max(height, 1)

    if mean_saturation < 0.075 and black_fraction >= 0.14 and aspect < 1.6:
        candidates = [("fundus_mono", 0.80), ("retinal_oct", 0.12), ("anterior_oct", 0.08)]
    elif mean_saturation < 0.075 and aspect >= 2.0:
        candidates = [("retinal_oct", 0.91), ("anterior_oct", 0.09)]
    elif mean_saturation < 0.075:
        candidates = [("anterior_oct", 0.66), ("retinal_oct", 0.34)]
    elif aspect >= 1.75 and black_fraction >= 0.12:
        candidates = [("fundus_uwf", 0.78), ("fundus_color", 0.13), ("slit_lamp", 0.09)]
    elif aspect >= 1.6:
        candidates = [("slit_lamp", 0.57), ("fundus_uwf", 0.43)]
    elif black_fraction >= 0.14:
        candidates = [("fundus_color", 0.76), ("slit_lamp", 0.24)]
    else:
        candidates = [("slit_lamp", 0.55), ("fundus_color", 0.45)]
    study_type, confidence = candidates[0]
    return {
        "study_type": study_type,
        "display_name": STUDY_LABELS[study_type],
        "confidence": round(confidence, 3),
        "needs_confirmation": confidence < 0.75,
        "candidates": [
            {
                "study_type": key,
                "display_name": STUDY_LABELS[key],
                "confidence": round(value, 3),
            }
            for key, value in candidates
        ],
        "features": {
            "aspect_ratio": round(aspect, 3),
            "mean_saturation": round(mean_saturation, 3),
            "black_fraction": round(black_fraction, 3),
        },
    }


class UnifiedAnalyzer:
    def __init__(self, device: str = "auto") -> None:
        self.device = select_device(device)
        self._models: dict[str, tuple[nn.Module, dict[str, Any]]] = {}
        self._lock = threading.Lock()
        missing = [str(path) for path in MODEL_PATHS.values() if not path.is_file()]
        if not FUNDUS_DR_ENSEMBLE_PATH.is_file():
            missing.append(str(FUNDUS_DR_ENSEMBLE_PATH))
        if missing:
            raise FileNotFoundError(f"Не найдена модель: {missing[0]}")
        self._fundus_dr_ensemble = json.loads(
            FUNDUS_DR_ENSEMBLE_PATH.read_text(encoding="utf-8")
        )

    def status(self) -> dict[str, Any]:
        return {
            "status": "ready",
            "device": str(self.device),
            "diagnostic_models": len(MODEL_PATHS),
            "study_types": [
                {"id": key, "name": value} for key, value in STUDY_LABELS.items()
            ],
            "loaded_models": sorted(self._models),
            "clinical_status": "research_only_not_a_diagnosis",
        }

    def _load_model(self, name: str) -> tuple[nn.Module, dict[str, Any]]:
        if name in self._models:
            return self._models[name]
        checkpoint = torch.load(
            MODEL_PATHS[name], map_location="cpu", weights_only=False
        )
        architecture = checkpoint.get("architecture", "resnet18")
        if architecture == "efficientnet_b0":
            output_classes = int(
                checkpoint["model_state_dict"]["classifier.1.weight"].shape[0]
            )
            model = efficientnet_b0(weights=None)
            model.classifier[1] = nn.Linear(
                model.classifier[1].in_features, output_classes
            )
        elif str(architecture).startswith("resnet18"):
            output_classes = int(checkpoint["model_state_dict"]["fc.weight"].shape[0])
            model = resnet18(weights=None)
            model.fc = nn.Linear(model.fc.in_features, output_classes)
        else:
            raise ValueError(f"Неподдерживаемая архитектура: {architecture}")
        model.load_state_dict(checkpoint["model_state_dict"])
        model.to(self.device).eval()
        self._models[name] = (model, checkpoint)
        return model, checkpoint

    @staticmethod
    def _input_size(checkpoint: dict[str, Any]) -> tuple[int, int]:
        if "input_size" in checkpoint:
            return tuple(int(value) for value in checkpoint["input_size"])
        if "image_size" in checkpoint:
            size = int(checkpoint["image_size"])
            return size, size
        return int(checkpoint["height"]), int(checkpoint["width"])

    @staticmethod
    def _tensor(
        image: Image.Image, checkpoint: dict[str, Any], size: tuple[int, int] | None = None
    ) -> torch.Tensor:
        transform = v2.Compose(
            [
                v2.ToImage(),
                v2.Resize(size or UnifiedAnalyzer._input_size(checkpoint), antialias=True),
                v2.ToDtype(torch.float32, scale=True),
                v2.Normalize(
                    checkpoint.get("normalization", {}).get("mean", IMAGENET_MEAN),
                    checkpoint.get("normalization", {}).get("std", IMAGENET_STD),
                ),
            ]
        )
        return transform(image.convert("RGB")).unsqueeze(0)

    def _probabilities(self, model_name: str, tensor: torch.Tensor) -> list[float]:
        model, _ = self._load_model(model_name)
        with torch.inference_mode():
            values = torch.softmax(model(tensor.to(self.device)), dim=1)[0].cpu()
        return [float(value) for value in values]

    def _multilabel_probabilities(
        self, model_name: str, tensor: torch.Tensor
    ) -> list[float]:
        model, _ = self._load_model(model_name)
        with torch.inference_mode():
            values = torch.sigmoid(model(tensor.to(self.device)))[0].cpu()
        return [float(value) for value in values]

    def _binary_result(
        self, model_name: str, image: Image.Image, threshold: float = 0.5
    ) -> dict[str, Any]:
        _, checkpoint = self._load_model(model_name)
        probability = self._probabilities(
            model_name, self._tensor(image, checkpoint)
        )[1]
        margin = abs(probability - threshold)
        return {
            "id": model_name,
            "name": DISPLAY_NAMES[model_name],
            "probability": round(probability, 6),
            "percentage": round(probability * 100, 1),
            "threshold": round(threshold, 6),
            "result": "signs_detected" if probability >= threshold else "signs_not_detected",
            "uncertain": margin < 0.10,
        }

    # ---------- Grad-CAM heatmaps: where the model looked ----------
    def _cam_maps(
        self, model_name: str, tensor: torch.Tensor, indices: list[int]
    ) -> dict[int, np.ndarray]:
        """Grad-CAM on the last ResNet block for several output indices (one forward pass)."""
        model, _ = self._load_model(model_name)
        captured: dict[str, torch.Tensor] = {}
        hook = model.layer4.register_forward_hook(
            lambda module, inputs, output: captured.__setitem__("activation", output)
        )
        maps: dict[int, np.ndarray] = {}
        try:
            with torch.enable_grad():
                logits = model(tensor.to(self.device))
                activation = captured["activation"]
                for position, index in enumerate(indices):
                    (gradient,) = torch.autograd.grad(
                        logits[0, index], activation, retain_graph=position < len(indices) - 1
                    )
                    weights = gradient.mean(dim=(2, 3), keepdim=True)
                    cam = torch.relu((weights * activation).sum(dim=1))[0].detach()
                    peak = float(cam.max())
                    cam = cam / peak if peak > 0 else torch.zeros_like(cam)
                    maps[index] = cam.detach().float().cpu().numpy()
        finally:
            hook.remove()
        return maps

    @staticmethod
    def _cam_png(cam: np.ndarray, aspect: float) -> str:
        """Small greyscale PNG (data URL); the browser colours and scales it over the image."""
        width, height = (96, max(8, round(96 / aspect))) if aspect >= 1 else (max(8, round(96 * aspect)), 96)
        image = Image.fromarray(np.uint8(np.clip(cam, 0, 1) * 255), "L").resize(
            (width, height), Image.Resampling.BICUBIC
        )
        buffer = io.BytesIO()
        image.save(buffer, "PNG", optimize=True)
        return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")

    def _attach_heatmaps(
        self, study_type: str, images: dict[str, Image.Image], analyses: list[dict[str, Any]]
    ) -> None:
        slot = next(iter(images))
        primary = images[slot]
        if study_type == "corneal_topography":
            _, checkpoint = self._load_model("keratoconus")
            size = int(checkpoint["image_size"])
            montage = Image.new("RGB", (size, size))
            tile = size // 2
            positions = {"axial": (0, 0), "anterior": (tile, 0), "posterior": (0, tile), "pachymetry": (tile, tile)}
            for name, position in positions.items():
                montage.paste(images[name].convert("RGB").resize((tile, tile), Image.Resampling.LANCZOS), position)
            cam = self._cam_maps("keratoconus", self._tensor(montage, checkpoint, (size, size)), [1])[1]
            half_h, half_w = cam.shape[0] // 2, cam.shape[1] // 2
            quadrants = {
                "axial": cam[:half_h, :half_w], "anterior": cam[:half_h, half_w:],
                "posterior": cam[half_h:, :half_w], "pachymetry": cam[half_h:, half_w:],
            }
            for item in analyses:
                item["heatmap"] = {
                    "tiles": {name: self._cam_png(part, 1.0) for name, part in quadrants.items()},
                    "empty": bool(cam.max() <= 0),
                }
            return
        groups: dict[str, list[tuple[dict[str, Any], int]]] = {}
        for item in analyses:
            if item["id"] == "uwf_retinal_disease":
                model_name = "uwf_retinal_disease"
                names = list(self._load_model(model_name)[1]["class_names"])
                index = names.index(item["predicted_class"])
            elif study_type in {"fundus_color", "fundus_mono"}:
                model_name = item.get("source_model", "fundus_multidisease")
                if model_name not in MODEL_PATHS:
                    continue
                names = list(self._load_model(model_name)[1]["class_names"])
                if item["id"] not in names:
                    continue
                index = names.index(item["id"])
            elif item["id"] in MODEL_PATHS:
                model_name, index = item["id"], 1
            else:
                continue
            groups.setdefault(model_name, []).append((item, index))
        for model_name, entries in groups.items():
            _, checkpoint = self._load_model(model_name)
            height, width = self._input_size(checkpoint)
            maps = self._cam_maps(model_name, self._tensor(primary, checkpoint), sorted({index for _, index in entries}))
            for item, index in entries:
                item["heatmap"] = {
                    "slot": slot,
                    "png": self._cam_png(maps[index], width / height),
                    "empty": bool(maps[index].max() <= 0),
                }

    def _keratoconus_result(self, images: dict[str, Image.Image]) -> dict[str, Any]:
        required = ("axial", "anterior", "posterior", "pachymetry")
        missing = [name for name in required if name not in images]
        if missing:
            raise ValueError(f"Не хватает карты: {missing[0]}")
        _, checkpoint = self._load_model("keratoconus")
        image_size = int(checkpoint["image_size"])
        tile_size = image_size // 2
        montage = Image.new("RGB", (image_size, image_size))
        positions = {
            "axial": (0, 0),
            "anterior": (tile_size, 0),
            "posterior": (0, tile_size),
            "pachymetry": (tile_size, tile_size),
        }
        for name in required:
            tile = images[name].convert("RGB").resize(
                (tile_size, tile_size), Image.Resampling.LANCZOS
            )
            montage.paste(tile, positions[name])
        probability = self._probabilities(
            "keratoconus",
            self._tensor(montage, checkpoint, (image_size, image_size)),
        )[1]
        return {
            "id": "keratoconus",
            "name": DISPLAY_NAMES["keratoconus"],
            "probability": round(probability, 6),
            "percentage": round(probability * 100, 1),
            "threshold": 0.5,
            "result": "signs_detected" if probability >= 0.5 else "signs_not_detected",
            "uncertain": abs(probability - 0.5) < 0.10,
        }

    def _uwf_result(self, image: Image.Image) -> dict[str, Any]:
        _, checkpoint = self._load_model("uwf_retinal_disease")
        probabilities = self._probabilities(
            "uwf_retinal_disease", self._tensor(image, checkpoint)
        )
        class_names = checkpoint["class_names"]
        ranked = sorted(
            zip(class_names, probabilities), key=lambda item: item[1], reverse=True
        )
        top_name, top_probability = ranked[0]
        return {
            "id": "uwf_retinal_disease",
            "name": "Классификация UWF-снимка",
            "predicted_class": top_name,
            "predicted_name": UWF_DISPLAY_NAMES[top_name],
            "probability": round(top_probability, 6),
            "percentage": round(top_probability * 100, 1),
            "threshold": 0.60,
            "threshold_kind": "confidence",
            "uncertain": top_probability < 0.60,
            "probabilities": [
                {
                    "id": name,
                    "name": UWF_DISPLAY_NAMES[name],
                    "probability": round(probability, 6),
                    "percentage": round(probability * 100, 1),
                }
                for name, probability in ranked
            ],
        }

    def _fundus_multidisease_results(
        self, image: Image.Image, study_type: str
    ) -> list[dict[str, Any]]:
        model_name = "fundus_multidisease"
        _, checkpoint = self._load_model(model_name)
        if checkpoint.get("task_type") not in {"multi_label", "masked_multi_label"}:
            raise ValueError("Некорректный формат мультилейбл-модели глазного дна")
        class_names = list(checkpoint["class_names"])
        probabilities = self._multilabel_probabilities(
            model_name, self._tensor(image, checkpoint)
        )
        thresholds = checkpoint.get("decision_thresholds", {})
        info_keys = {
            "amd": "amd_fundus",
            "diabetic_retinopathy": "dr",
            "glaucoma": "glaucoma",
        }
        enabled = checkpoint.get("deployment_enabled", {})
        results = []
        for name, probability in zip(class_names, probabilities, strict=True):
            if enabled and not bool(enabled.get(name, False)):
                continue
            threshold = float(thresholds.get(name, 0.5))
            results.append(
                {
                    "id": name,
                    "name": DISPLAY_NAMES.get(name, name),
                    "info_key": info_keys.get(name, name),
                    "source_model": model_name,
                    "source_model_name": "Единая модель обычного глазного дна",
                    "probability": round(probability, 6),
                    "percentage": round(probability * 100, 1),
                    "threshold": round(threshold, 6),
                    "result": (
                        "signs_detected"
                        if probability >= threshold
                        else "signs_not_detected"
                    ),
                    "uncertain": abs(probability - threshold) < 0.10,
                }
            )
        # Preserve v3 heads; DR/glaucoma use v5 and only myopia uses v6.
        for model_key, targets in (
            ("fundus_selected_v5", FUNDUS_V5_TARGETS),
            ("fundus_myopia_v6", FUNDUS_V6_TARGETS),
        ):
            _, selected_checkpoint = self._load_model(model_key)
            selected_names = list(selected_checkpoint["class_names"])
            if not targets.issubset(selected_names):
                raise ValueError("В новой модели отсутствует согласованный диагноз")
            selected_scores = dict(zip(selected_names, self._multilabel_probabilities(
                model_key, self._tensor(image, selected_checkpoint)
            ), strict=True))
            for item in results:
                name = item["id"]
                if name not in targets:
                    continue
                probability = float(selected_scores[name])
                threshold = float(selected_checkpoint["decision_thresholds"][name])
                item.update(
                    source_model=model_key,
                    source_model_name=("Модель миопии v6" if model_key == "fundus_myopia_v6"
                                       else "Модель глазного дна v5"),
                    probability=round(probability, 6),
                    percentage=round(probability * 100, 1),
                    threshold=round(threshold, 6),
                    result="signs_detected" if probability >= threshold else "signs_not_detected",
                    uncertain=abs(probability - threshold) < 0.10,
                )
        if "diabetic_retinopathy" in FUNDUS_V5_TARGETS:
            return results
        dr_result = next(
            item for item in results if item["id"] == "diabetic_retinopathy"
        )
        _, dr_checkpoint = self._load_model("fundus_dr")
        efficientnet_probability = self._probabilities(
            "fundus_dr", self._tensor(image, dr_checkpoint)
        )[1]
        components = self._fundus_dr_ensemble["components"]
        resnet_weight = float(components["fundus_multidisease"]["weight"])
        efficientnet_weight = float(components["fundus_dr"]["weight"])
        resnet_probability = float(dr_result["probability"])
        probability = (
            resnet_weight * resnet_probability
            + efficientnet_weight * efficientnet_probability
        )
        threshold = float(
            self._fundus_dr_ensemble["decision_thresholds"][study_type]
        )
        dr_result.update(
            {
                "source_model": "fundus_dr_ensemble",
                "source_model_name": "Ансамбль моделей диабетической ретинопатии",
                "probability": round(probability, 6),
                "percentage": round(probability * 100, 1),
                "threshold": round(threshold, 6),
                "result": (
                    "signs_detected"
                    if probability >= threshold
                    else "signs_not_detected"
                ),
                "uncertain": abs(probability - threshold) < 0.10,
                "component_scores": {
                    "resnet18": round(resnet_probability, 6),
                    "efficientnet_b0": round(efficientnet_probability, 6),
                },
            }
        )
        return results

    def analyze(
        self,
        study_type: str,
        images: dict[str, Image.Image],
        infectious_keratitis_context: bool = False,
    ) -> dict[str, Any]:
        if not images:
            raise ValueError("Снимок не загружен")
        if study_type == "auto":
            if len(images) != 1:
                raise ValueError("Автоопределение принимает один снимок")
            suggestion = suggest_study_type(next(iter(images.values())))
            if suggestion["needs_confirmation"]:
                return {
                    "status": "needs_modality_confirmation",
                    "modality_suggestion": suggestion,
                    "clinical_status": "research_only_not_a_diagnosis",
                }
            study_type = suggestion["study_type"]
        else:
            suggestion = None
        if study_type not in STUDY_MODELS:
            raise ValueError(f"Неподдерживаемый тип исследования: {study_type}")
        if study_type == "slit_lamp" and not infectious_keratitis_context:
            return {
                "status": "needs_clinical_context",
                "study_type": study_type,
                "study_name": STUDY_LABELS[study_type],
                "message": (
                    "HSK-модель применима только для различения герпетического, "
                    "бактериального и грибкового кератита после предварительного "
                    "подтверждения инфекционного кератита врачом."
                ),
                "clinical_status": "research_only_not_a_diagnosis",
            }

        quality = {
            name: technical_quality(image) for name, image in images.items()
        }
        primary = next(iter(images.values()))
        with self._lock:
            if study_type in {"fundus_color", "fundus_mono"}:
                analyses = self._fundus_multidisease_results(primary, study_type)
            elif study_type == "fundus_uwf":
                analyses = [self._uwf_result(primary)]
            elif study_type == "retinal_oct":
                analyses = [
                    self._binary_result(name, primary)
                    for name in ("amd", "dme", "erm", "rvo", "vid")
                ]
            elif study_type == "anterior_oct":
                analyses = [self._binary_result("corneal_opacity", primary)]
            elif study_type == "slit_lamp":
                operating_point = json.loads(
                    (
                        ROOT
                        / "runs/ik_hsk_infectious/slid_transfer_v1/operating_point.json"
                    ).read_text(encoding="utf-8")
                )
                analyses = [
                    self._binary_result(
                        "hsk", primary, float(operating_point["threshold"])
                    )
                ]
            else:
                analyses = [self._keratoconus_result(images)]
            try:
                self._attach_heatmaps(study_type, images, analyses)
            except Exception as error:  # a missing heatmap must never block the report
                print(f"heatmap skipped: {type(error).__name__}: {error}", flush=True)
        return {
            "status": "ok",
            "study_type": study_type,
            "study_name": STUDY_LABELS[study_type],
            "device": str(self.device),
            "modality_suggestion": suggestion,
            "quality": quality,
            "analyses": analyses,
            "clinical_status": "research_only_not_a_diagnosis",
            "disclaimer": (
                "Результат предназначен только для исследования, не является "
                "диагнозом и не заменяет осмотр офтальмолога."
            ),
        }


def load_image(path: Path) -> Image.Image:
    if not path.is_file():
        raise FileNotFoundError(path)
    with Image.open(path) as image:
        image.load()
        return image.convert("RGB")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--study-type",
        choices=("auto", *STUDY_MODELS.keys()),
        required=True,
    )
    parser.add_argument("--image", type=Path)
    parser.add_argument("--axial", type=Path)
    parser.add_argument("--anterior", type=Path)
    parser.add_argument("--posterior", type=Path)
    parser.add_argument("--pachymetry", type=Path)
    parser.add_argument("--infectious-keratitis-context", action="store_true")
    parser.add_argument("--device", choices=("auto", "mps", "cpu"), default="auto")
    args = parser.parse_args()
    if args.study_type == "corneal_topography":
        paths = {
            "axial": args.axial,
            "anterior": args.anterior,
            "posterior": args.posterior,
            "pachymetry": args.pachymetry,
        }
        if any(path is None for path in paths.values()):
            parser.error("Для топографии нужны четыре карты")
        images = {name: load_image(path) for name, path in paths.items() if path}
    else:
        if args.image is None:
            parser.error("Нужен --image")
        images = {"image": load_image(args.image)}
    result = UnifiedAnalyzer(args.device).analyze(
        args.study_type,
        images,
        infectious_keratitis_context=args.infectious_keratitis_context,
    )
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
