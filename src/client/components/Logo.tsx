import { type Component, onMount, onCleanup } from 'solid-js';
import { startNewConversation } from '../stores/appStore';

const Logo: Component = () => {
  let logoSvg: SVGSVGElement | undefined;
  let leftPupil: SVGCircleElement | undefined;
  let rightPupil: SVGCircleElement | undefined;

  const leftEyeX = 13;
  const rightEyeX = 58.89;
  const eyeY = 46.25;
  const eyeRadius = 12;
  const irisRadius = 9.27;
  const maxOffset = eyeRadius - irisRadius;
  const eyesCenterX = (leftEyeX + rightEyeX) / 2;
  const eyesCenterY = eyeY;

  const handleMouseMove = (e: MouseEvent) => {
    if (!logoSvg || !leftPupil || !rightPupil) return;

    const rect = logoSvg.getBoundingClientRect();
    const scaleX = 100 / rect.width;
    const scaleY = 80 / rect.height;

    const mouseX = (e.clientX - rect.left) * scaleX;
    const mouseY = (e.clientY - rect.top) * scaleY;

    const dx = mouseX - eyesCenterX;
    const dy = mouseY - eyesCenterY;
    const dist = Math.sqrt(dx * dx + dy * dy);

    let offsetX = 0,
      offsetY = 0;
    if (dist > 0) {
      offsetX = (dx / dist) * maxOffset;
      offsetY = (dy / dist) * maxOffset;
    }

    offsetX = Math.max(0, offsetX);
    offsetY = Math.max(0, offsetY);

    leftPupil.setAttribute('transform', `translate(${offsetX}, ${offsetY})`);
    rightPupil.setAttribute('transform', `translate(${offsetX}, ${offsetY})`);
  };

  onMount(() => {
    document.addEventListener('mousemove', handleMouseMove);
  });

  onCleanup(() => {
    document.removeEventListener('mousemove', handleMouseMove);
  });

  return (
    <div class="logo" id="logo" style={{ cursor: 'pointer' }} onClick={startNewConversation}>
      <svg
        ref={logoSvg}
        id="logo-svg"
        viewBox="0 0 100 80"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Left eye */}
        <circle cx="27" cy="46" r="14" fill="white" />
        <circle ref={leftPupil} id="left-pupil" cx="29" cy="46" r="12" fill="var(--bg)" />
        {/* Right eye */}
        <circle cx="73" cy="46" r="14" fill="white" />
        <circle ref={rightPupil} id="right-pupil" cx="75" cy="46" r="12" fill="var(--bg)" />
        {/* Mouth */}
        <rect x="0" y="74.6" width="100" height="5.24" fill="white" />
      </svg>
      <span>RowBot</span>
    </div>
  );
};

export default Logo;
