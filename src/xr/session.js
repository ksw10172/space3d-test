import { Quaternion, Vector3 } from 'three';

// Height of the aiming mark above the screen centre (-1 to 1). It lets the phone tilt down like when reading.
export const AIM_NDC_Y = 0.36;

const vector = ({ x, y, z }) => ({ x, y, z });

export async function supportsAR() {
  return Boolean(globalThis.isSecureContext && await navigator.xr?.isSessionSupported('immersive-ar'));
}

export function sessionErrorMessage(error) {
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
    return '카메라나 AR 권한이 차단됐습니다. 브라우저 설정에서 권한을 확인하세요.';
  }
  if (error?.name === 'NotSupportedError') {
    return '이 기기나 브라우저에서 카메라 AR 또는 촬영에 필요한 기능을 쓸 수 없습니다. 가상 방을 열 수 있습니다.';
  }
  return '카메라를 열 수 없습니다. 다른 앱에서 카메라를 쓰고 있다면 닫고 다시 시작하세요.';
}

export async function startAR({ overlay, canvas, onFrame, onTracking, onEnd }) {
  if (!navigator.xr) throw new DOMException('WebXR unavailable', 'NotSupportedError');

  const session = await navigator.xr.requestSession('immersive-ar', {
    requiredFeatures: ['hit-test', 'dom-overlay'],
    optionalFeatures: ['local-floor', 'anchors'],
    domOverlay: { root: overlay }
  });

  const anchors = new Map();
  const pending = new Map();
  const orientation = new Quaternion();
  const axis = new Vector3();
  const stopSelection = event => event.preventDefault();
  let reference;
  let hitSource;
  let gl;
  let layer;
  let frameId;
  let ended = false;
  let started = false;
  let endPromise;
  let trackingLost = false;
  let anchorTrackingLost = false;
  let anchorsEnabled = !session.enabledFeatures || session.enabledFeatures.includes('anchors');

  function onReset() {
    onTracking('reset');
  }

  function dispose(error) {
    if (ended) return;
    ended = true;
    if (frameId != null) session.cancelAnimationFrame(frameId);
    try { hitSource?.cancel(); } catch { /* Source already stopped. */ }
    for (const { anchor } of anchors.values()) anchor.delete();
    anchors.clear();
    pending.clear();
    if (gl) gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    reference?.removeEventListener('reset', onReset);
    overlay.removeEventListener('beforexrselect', stopSelection);
    session.removeEventListener('end', onSessionEnd);
    if (started) onEnd(error);
  }

  function onSessionEnd() {
    dispose();
  }

  function stop(error) {
    if (ended) return endPromise;
    dispose(error);
    endPromise = session.end().catch(() => { /* The browser may already have ended the session. */ });
    return endPromise;
  }

  overlay.addEventListener('beforexrselect', stopSelection);
  session.addEventListener('end', onSessionEnd);

  function addPendingAnchors(frame) {
    if (!anchorsEnabled || !frame.createAnchor) return;
    for (const [id, entry] of pending) {
      if (entry.requested) continue;
      entry.requested = true;
      let request;
      try {
        request = frame.createAnchor(new XRRigidTransform(entry.point), reference);
      } catch (error) {
        request = Promise.reject(error);
      }
      Promise.resolve(request).then(anchor => {
        if (ended || pending.get(id) !== entry) {
          anchor.delete();
          return;
        }
        pending.delete(id);
        anchors.set(id, { anchor, last: entry.point });
      }).catch(error => {
        if (pending.get(id) === entry) pending.delete(id);
        if (error?.name === 'NotSupportedError') {
          anchorsEnabled = false;
          pending.clear();
        }
      });
    }
  }

  function updateAnchors(frame) {
    const positions = new Map();
    let missing = false;
    let jumped = false;
    for (const [id, entry] of anchors) {
      const pose = frame.getPose(entry.anchor.anchorSpace, reference);
      if (!pose) {
        missing = true;
        continue;
      }
      const current = vector(pose.transform.position);
      const previous = entry.last;
      if (Math.hypot(current.x - previous.x, current.y - previous.y, current.z - previous.z) > .15) jumped = true;
      entry.last = current;
      positions.set(id, current);
    }
    if (missing !== anchorTrackingLost) {
      anchorTrackingLost = missing;
      onTracking(missing ? 'anchor-lost' : 'anchor-restored');
    }
    if (jumped) onTracking('jump');
    return positions;
  }

  function renderFrame(_time, frame) {
    if (ended) return;
    try {
      frameId = session.requestAnimationFrame(renderFrame);
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      const t = performance.now();
      const viewer = frame.getViewerPose(reference);
      const view = viewer?.views[0];
      if (!view) {
        if (!trackingLost) onTracking('lost');
        trackingLost = true;
        return;
      }
      if (trackingLost) onTracking('restored');
      trackingLost = false;

      const transform = viewer.transform;
      orientation.copy(transform.orientation);
      const projection = view.projectionMatrix;
      const camera = {
        t,
        position: vector(transform.position),
        forward: vector(axis.set(0, 0, -1).applyQuaternion(orientation)),
        up: vector(axis.set(0, 1, 0).applyQuaternion(orientation)),
        // The lens centre is slightly off the screen centre, so aim through the on-screen mark.
        aim: vector(axis.set(projection[8] / projection[0], (AIM_NDC_Y + projection[9]) / projection[5], -1)
          .normalize().applyQuaternion(orientation)),
        fovY: Math.atan((1 + projection[9]) / projection[5]) + Math.atan((1 - projection[9]) / projection[5]),
        aspect: projection[5] / projection[0],
        lens: { sx: projection[0], sy: projection[5], ox: projection[8], oy: projection[9] }
      };
      const floorSamples = [];
      for (const hit of frame.getHitTestResults(hitSource)) {
        const pose = hit.getPose(reference);
        if (pose) {
          axis.set(0, 1, 0).applyQuaternion(orientation.copy(pose.transform.orientation));
          floorSamples.push({ y: pose.transform.position.y, normalY: axis.y });
        }
      }
      addPendingAnchors(frame);
      onFrame({ camera, floorSamples, anchorPositions: updateAnchors(frame) });
    } catch (error) {
      void stop(error);
    }
  }

  try {
    try {
      reference = await session.requestReferenceSpace('local-floor');
    } catch {
      reference = await session.requestReferenceSpace('local');
    }
    const viewer = await session.requestReferenceSpace('viewer');
    hitSource = await session.requestHitTestSource({ space: viewer });
    if (ended) {
      hitSource.cancel();
      throw new DOMException('XR session ended', 'InvalidStateError');
    }
    reference.addEventListener('reset', onReset);
    gl = canvas.getContext('webgl', { alpha: true, xrCompatible: true });
    if (!gl) throw new DOMException('WebGL unavailable', 'NotSupportedError');
    await gl.makeXRCompatible();
    if (ended) throw new DOMException('XR session ended', 'InvalidStateError');
    layer = new XRWebGLLayer(session, gl, { alpha: true });
    session.updateRenderState({ baseLayer: layer });
    frameId = session.requestAnimationFrame(renderFrame);
    started = true;
  } catch (error) {
    await stop();
    throw error;
  }

  return {
    stop,
    anchor(id, point) {
      if (!ended && anchorsEnabled) pending.set(id, { point, requested: false });
    },
    removeAnchor(id) {
      pending.delete(id);
      anchors.get(id)?.anchor.delete();
      anchors.delete(id);
    }
  };
}
