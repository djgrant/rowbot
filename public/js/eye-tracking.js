// ========================================
// Eye Tracking Animation Module
// ========================================

export function initEyeTracking() {
  const logoSvg = document.getElementById("logo-svg");
  const leftPupil = document.getElementById("left-pupil");
  const rightPupil = document.getElementById("right-pupil");

  if (!logoSvg || !leftPupil || !rightPupil) return;

  // Eye centers in SVG coordinates
  const leftEyeX = 13;
  const rightEyeX = 58.89;
  const eyeY = 46.25;
  const eyeRadius = 12;
  const irisRadius = 9.27;
  const maxOffset = eyeRadius - irisRadius;

  const eyesCenterX = (leftEyeX + rightEyeX) / 2;
  const eyesCenterY = eyeY;

  document.addEventListener("mousemove", (e) => {
    const rect = logoSvg.getBoundingClientRect();
    const scaleX = 100 / rect.width;
    const scaleY = 80 / rect.height;

    const mouseX = (e.clientX - rect.left) * scaleX;
    const mouseY = (e.clientY - rect.top) * scaleY;

    const dx = mouseX - eyesCenterX;
    const dy = mouseY - eyesCenterY;
    const dist = Math.sqrt(dx * dx + dy * dy);

    let offsetX = 0, offsetY = 0;
    if (dist > 0) {
      offsetX = (dx / dist) * maxOffset;
      offsetY = (dy / dist) * maxOffset;
    }

    offsetX = Math.max(0, offsetX);
    offsetY = Math.max(0, offsetY);

    leftPupil.setAttribute("transform", `translate(${offsetX}, ${offsetY})`);
    rightPupil.setAttribute("transform", `translate(${offsetX}, ${offsetY})`);
  });
}
