---
license: apache-2.0
base_model: depth-anything/Depth-Anything-V2-Metric-Indoor-Small-hf
library_name: transformers.js
pipeline_tag: depth-estimation
tags:
- onnx
- depth-anything-v2
- metric-depth
---

# Depth-Anything-V2-Metric-Indoor-Small (ONNX)

ONNX export of [depth-anything/Depth-Anything-V2-Metric-Indoor-Small-hf](https://huggingface.co/depth-anything/Depth-Anything-V2-Metric-Indoor-Small-hf) for in-browser use with transformers.js.
It predicts **metric depth in metres** (indoor head, `max_depth` 20).

## Contract

- Input `pixel_values`: float32 `[1, 3, H, W]`. H and W are dynamic and must be multiples of 14.
  Preprocessing: resize (bilinear), divide by 255, normalise with ImageNet mean `[0.485, 0.456, 0.406]` and std `[0.229, 0.224, 0.225]`.
- Output `predicted_depth`: float32 `[1, H, W]`, in metres.

## Files

- `onnx/model.onnx`: fp32
- `onnx/model_fp16.onnx`: fp16 weights, fp32 inputs and outputs
- `onnx/model_quantized.onnx`: dynamic uint8 weights

## Parity against the PyTorch model

50 ARKitScenes frames (256x192) at sizes (W x H) 280x210, 224x168, 168x126, 518x392, ONNX Runtime 1.24.4 CPU.

- fp32: max abs diff 8.96e-05 m, worst median relative diff 4.71e-06
- fp16: checked by browser self-test only (ONNX Runtime CPU cannot run it)
- q8: median relative diff 0.0304 (worst image/size 0.279, max abs diff 3.97 m).
- Median depth at 280x210 divided by median depth at 518x392: 1.300.
  The metric head is not scale-invariant across input sizes, so a consumer running at a small size may need to rescale.

## How it was exported

`torch.onnx.export` (legacy exporter, opset 17, dynamic H and W) of a wrapper returning `predicted_depth`;
fp16 with `onnxruntime.transformers.float16.convert_float_to_float16(keep_io_types=True)`;
q8 with `quantize_dynamic(weight_type=QUInt8)`. Script: `tools/export_metric_depth.py` in the DepthLens-Live repository.

## Licence

Apache-2.0, following the Depth-Anything-V2 Small model licence. Trained on Hypersim (indoor).
