import { type Component, createSignal, onMount, Show } from 'solid-js';
import { isLoading, setIsLoading, hasShownPanels, setMobileInputOpen, mobileInputOpen, setRememberedInputState, rememberedInputState, showSidePanels } from '../stores/appStore';
import { sendMessage } from '../utils/api';
import { SVG_ICONS } from '../utils/icons';

const InputArea: Component = () => {
  const [inputValue, setInputValue] = createSignal('');
  const [inputClass, setInputClass] = createSignal('centered');
  const [thinkingDots, setThinkingDots] = createSignal('');
  let textareaRef: HTMLTextAreaElement | undefined;
  let thinkingInterval: number | undefined;

  const autoResize = () => {
    if (!textareaRef) return;
    textareaRef.style.height = 'auto';
    textareaRef.style.height = Math.min(textareaRef.scrollHeight, 120) + 'px';
  };

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    const content = inputValue().trim();
    if (!content) return;

    showSidePanels();
    setInputValue('');
    autoResize();
    setInputClass('bottom');
    setMobileInputOpen(false);

    setIsLoading(true);

    // Thinking animation
    let dotCount = 0;
    thinkingInterval = setInterval(() => {
      dotCount = (dotCount % 3) + 1;
      setThinkingDots('.'.repeat(dotCount));
    }, 400) as any;

    try {
      await sendMessage(content);
    } finally {
      setIsLoading(false);
      if (thinkingInterval) {
        clearInterval(thinkingInterval);
        setThinkingDots('');
      }
      if (window.innerWidth > 768) {
        textareaRef?.focus();
      }
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const handleFocus = () => {
    if (window.innerWidth <= 768) {
      if (!mobileInputOpen()) {
        if (inputClass().includes('bottom')) {
          setRememberedInputState('bottom');
        } else if (inputClass().includes('centered')) {
          setRememberedInputState('centered');
        }
        setInputClass('');
        setMobileInputOpen(true);
        document.body.classList.add('mobile-input-open');
      }
    }
  };

  const handleBlur = () => {
    if (window.innerWidth <= 768) {
      setTimeout(() => {
        const remembered = rememberedInputState();
        if (remembered) {
          setInputClass(remembered);
          setRememberedInputState(null);
        }
        setMobileInputOpen(false);
        document.body.classList.remove('mobile-input-open');
      }, 100);
    }
  };

  onMount(() => {
    if (window.innerWidth > 768) {
      textareaRef?.focus();
    }
  });

  const placeholder = () => {
    if (isLoading()) {
      return 'Thinking' + thinkingDots();
    }
    return 'Ask anything';
  };

  return (
    <>
      <div
        class="mobile-input-overlay"
        classList={{ active: mobileInputOpen() }}
        onClick={() => {
          setMobileInputOpen(false);
          textareaRef?.blur();
        }}
      />
      <div
        id="input-area"
        classList={{
          [inputClass()]: true,
          'mobile-input-modal': mobileInputOpen(),
        }}
      >
        <Show when={inputClass() === 'centered'}>
          <div id="input-quote">the language you speak determines how you think</div>
        </Show>
        <form id="input-form" onSubmit={handleSubmit}>
          <div
            id="turnstile-widget"
            class="cf-turnstile"
            data-sitekey="0x4AAAAAACV4u6dlmgHfqiIQ"
            data-callback="onTurnstileSuccess"
            data-theme="dark"
            data-size="compact"
          />
          <textarea
            ref={textareaRef}
            id="user-input"
            placeholder={placeholder()}
            rows="1"
            value={inputValue()}
            onInput={(e) => {
              setInputValue(e.currentTarget.value);
              autoResize();
            }}
            onKeyDown={handleKeyDown}
            onFocus={handleFocus}
            onBlur={handleBlur}
            disabled={isLoading()}
          />
          <button
            type="submit"
            id="send-btn"
            classList={{ loading: isLoading() }}
          >
            <Show when={isLoading()} fallback={<SVG_ICONS.send />}>
              <span class="spinner" />
            </Show>
          </button>
        </form>
      </div>
    </>
  );
};

export default InputArea;
