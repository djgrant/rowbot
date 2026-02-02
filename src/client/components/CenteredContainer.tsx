import { type Component, type JSX } from 'solid-js';

type Props = {
  children: JSX.Element;
  className?: string;
  outerClassName?: string;
  minHeightClass?: string;
  paddingClass?: string;
  offsetRatio?: number;
};

const joinClasses = (...parts: Array<string | undefined>) =>
  parts.filter(Boolean).join(' ');

export const CenteredContainer: Component<Props> = (props) => {
  const k = Math.max(0, Math.min(0.49, props.offsetRatio ?? 0.1));
  const topGrow = 0.5 - k;
  const bottomGrow = 0.5 + k;

  return (
    <div
      class={joinClasses(
        'centered-container',
        props.minHeightClass,
        props.paddingClass,
        props.outerClassName
      )}
    >
      <div
        aria-hidden="true"
        class="centered-container-spacer"
        style={{ flex: `${topGrow} 1 0%` }}
      />
      <div class={joinClasses('centered-container-content', props.className)}>
        {props.children}
      </div>
      <div
        aria-hidden="true"
        class="centered-container-spacer"
        style={{ flex: `${bottomGrow} 1 0%` }}
      />
    </div>
  );
};

export default CenteredContainer;
