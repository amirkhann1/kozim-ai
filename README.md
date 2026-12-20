# Iris by Kozim AI

AI screening of the eye fundus with a smartphone.

Iris has two parts: a low-cost attachment that turns a phone camera into a fundus camera, and an AI platform that checks a retinal photo for signs of 8 conditions in seconds. A doctor always makes the final decision.

> **Private repository.** Do not share the code, and never commit model weights, datasets or patient data (see `.gitignore`).

## What the model detects
Referable diabetic retinopathy, diabetic retinopathy, glaucoma, age-related macular degeneration (AMD), myopia, drusen, retinal vein occlusion, retinitis.

- Model: ConvNeXt-Tiny, 448 px, version 7
- Training data: 21,277 fundus images from 11 public datasets
- Explainability: Grad-CAM heatmaps for every finding
- Fundus check: warns when a photo does not look like a fundus image

## Platform
- Analysis of a fundus photo with probability scores, thresholds and heatmaps
- Doctor workspace: patients, study history and trends
- Doctor review: confirm or reject each AI finding, conclusion, signature
- One-page PDF report

## Repository layout
| Folder | What it is |
|---|---|
| `iris/` | FastAPI server: API, accounts, patients, reports |
| `site_classic/` | Doctor workstation: patients, new analysis, review and signing (Russian; plain HTML/CSS/JS, no build step) |
| `website/` | Public landing page (single static `index.html`) |
| `app_v7/` | Lightweight local app for the v7 model |
| `tools/` | Helper scripts; `tools/mock_server.py` is a stand-in API with sample data for working on the interface without the model |
| `tests/ui/` | Browser tests for the interface (`node --test "tests/ui/*.test.js"`, needs Node 22 and Playwright) |

Split CSVs and SHA-256 manifests describe the datasets, so they can be downloaded again and verified. The images themselves are not stored here.

## Updating the interface on the PC
Put `site_classic/` next to `tools/install/Install-Iris.bat` and `install-iris.ps1` (zip them together) and double-click `Install-Iris.bat` on the PC. It keeps the old interface as `site_classic_backup_<date>`, installs the new one, adds an "Iris" desktop shortcut and starts Iris. `iris_data` is not touched.

## Running locally (Windows)
1. Install Python 3.12 and create the environment:
   `python -m venv .venv` then `.venv\Scripts\pip install -r requirements.txt`
2. Put the model weights in `runs/fundus_multidisease/` (not in Git; ask the team).
3. Double-click `Iris.bat` and open http://127.0.0.1:8780

## Status
- Iris attachment built and working
- Prototype checked by a doctor at Sono8 Clinic on 100+ images; pilot there since October 2026
- Prize-winner, Republican Competition of Scientific Projects (РКНП) 2026

## Documentation
- [Model card](docs/MODEL_CARD.md)
- [Datasets](docs/DATASETS.md)
- [Changelog](docs/CHANGELOG.md)

## Team
Amirkhan Kopbayev (founder), Agzamkhan Nurali (co-founder), Zhandarbek Khamzin (engineer), Shyngyskhan Abdesh (research, media, finance).

*Iris is a screening aid, not a medical diagnosis.*

© 2026 Kozim AI. All rights reserved. See [LICENSE](LICENSE).
