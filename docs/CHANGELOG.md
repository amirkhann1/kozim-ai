# Changelog: fundus model

Results are macro ROC-AUC across disease classes on held-out test images.
Test sets differ between versions, so numbers from different rows are not directly comparable.

## v7 (December 2026), current
- New architecture: ConvNeXt-Tiny at 448 px (previously ResNet-18 at 384 px).
- Dataset rebuilt from scratch on the new PC: about 21,600 images from 11 public datasets, new split.
- Added Ocular Toxoplasmosis data for retinitis and PALM for pathological myopia; JSIEC kept aside as an external test set.
- Field-of-view crop, asymmetric loss for rare classes, weight averaging (EMA), thresholds tuned on validation.
- 8 conditions: diabetic retinopathy (incl. referable), glaucoma, AMD, pathological myopia, drusen, retinal vein occlusion, retinitis.
- **Internal test: 0.965** (4,184 images). **External test (JSIEC): 0.961** (695 images).
- Replaces all earlier models in the app, including the separate glaucoma model.
- Known issues: drusen is still the weakest class; thresholds need recalibration on clinic data.

## v7, first attempt (October 2026)
- First ConvNeXt-Tiny training on the Mac: validation AUC about 0.957.
- Never tested and not used in the app; replaced by the December rebuild.

## v6 (August 2026)
- ResNet-18 at 384 px, fine-tuned from earlier versions; 9 classes.
- **Test: 0.920** (4,089 images).
- On the original 1,043-image test set: 0.905 versus 0.866 for the first version.
- Weak classes: drusen, vascular abnormality, retinitis (all relied mostly on one dataset, RFMiD).
- Training had saturated (overfitting after the first epoch), which led to the v7 redesign.

## v3 to v5 (2026)
- Step-by-step fine-tuning of the ResNet-18 model on more data.
- The app used a hybrid: v3 as the base, v5 for diabetic retinopathy and glaucoma, v6 for myopia, plus an EfficientNet-B0 ensemble for diabetic retinopathy.

## First version
- Initial fundus model trained on about 1,500 images.
- **Test: 0.866** (1,043 images).
