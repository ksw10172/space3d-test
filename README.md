# 공간 평면도 시제품

안드로이드 Chrome에서 방 구석을 찍으면 평면도를 만들고, 비춘 벽을 색으로 표시합니다. 사진과 영상은 저장하거나 보내지 않습니다.

- 카메라 촬영: ARCore를 지원하는 안드로이드 기기의 Chrome
- 그 밖의 기기: 가상 방과 저장한 결과 보기
- 시험: `npm test`, 가상 방 정확도: `node tests/accuracy.mjs`

Three.js(MIT)를 `vendor/`에 포함했습니다. 라이선스는 `vendor/three.LICENSE.txt`에 있습니다.
