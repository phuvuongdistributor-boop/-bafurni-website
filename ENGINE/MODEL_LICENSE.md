# Real pilot model provenance

The WEB-IMG03.1 pilot uses the 512px FP16 ONNX conversion of the BiRefNet
lite-matting family:

- Source/model card: https://huggingface.co/FixedSeed/lattice-vision
- Original family: BiRefNet_lite by ZhengPeng7
- Pilot file: `birefnet-lite-matting-512-fp16.onnx`
- SHA-256: `bf254b3b1449f4b39d2305ca43b577f3d98f097a21c84b9de35b8aebf4293fe2`
- Reported licence: MIT for the original BiRefNet family; retain the original
  notices and re-check the model card before redistribution.

The model file is not committed to GitHub. It is downloaded and hash-verified
by the Colab notebook or the local staging runner.
