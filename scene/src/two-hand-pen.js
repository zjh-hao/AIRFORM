export const SKETCH_SETTLE_MS = 3000;

export function sceneHandRoles(tracking) {
  const hands = tracking?.landmarks ?? [];
  const side = i => tracking?.handedness?.[i]?.[0]?.categoryName;
  const rights = hands.map((_, i) => i).filter(i => side(i) === 'Right' && hands[i]?.length === 21);
  return {
    right: rights.length === 1 ? rights[0] : null,
    walk: hands.length === 1 && hands[0]?.length === 21 && side(0) === 'Left',
  };
}

// Resolve roles on every frame because detector array order can change.
export function leftPenDown(tracking, rightIndex, isDrawing, classify) {
  const { handedness = [], landmarks = [], worldLandmarks = [] } = tracking;
  if (rightIndex == null || handedness[rightIndex]?.[0]?.categoryName !== 'Right') return false;
  const left = handedness.findIndex(labels => labels?.[0]?.categoryName === 'Left');
  if (left < 0 || landmarks[left]?.length !== 21 || landmarks[rightIndex]?.length !== 21) return false;
  const pose = classify(landmarks[left], worldLandmarks[left]);
  return Boolean(pose && (pose.fist || (isDrawing && !pose.openForRelease)));
}
