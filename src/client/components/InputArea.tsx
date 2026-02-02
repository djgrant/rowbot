import { type Component, createSignal, onMount, Show } from 'solid-js';
import { isLoading, setIsLoading, hasShownPanels, setMobileInputOpen, mobileInputOpen, setRememberedInputState, rememberedInputState, showSidePanels, inputAreaClass, setInputAreaClass } from '../stores/appStore';
import { sendMessage } from '../utils/api';
import { SVG_ICONS } from '../utils/icons';

const InputArea: Component = () => {
  const [inputValue, setInputValue] = createSignal('');
  const [thinkingDots, setThinkingDots] = createSignal('');
  let textareaRef: HTMLTextAreaElement | undefined;
  let thinkingInterval: number | undefined;
  const turnstileDisabled =
    import.meta.env.VITE_DISABLE_TURNSTILE === 'true' || import.meta.env.DEV;

  // Reset iOS zoom using visualViewport API
  const resetIOSZoom = () => {
    // Use visualViewport API to reset zoom if available
    if (window.visualViewport) {
      const viewport = window.visualViewport;
      if (viewport.scale !== 1) {
        // Scroll to reset zoom
        window.scrollTo(0, 0);
      }
    }
    // Also blur the active element to ensure keyboard is dismissed
    if (document.activeElement && document.activeElement !== textareaRef) {
      (document.activeElement as HTMLElement).blur();
    }
  };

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
    // Reset textarea height immediately for mobile
    if (textareaRef) {
      textareaRef.style.height = 'auto';
    }
    setInputAreaClass('bottom');
    setRememberedInputState('bottom'); // Update remembered state since panels are now shown
    setMobileInputOpen(false);
    document.body.classList.remove('mobile-input-open');
    // Reset iOS zoom
    resetIOSZoom();
    // Defer autoResize to let DOM update
    setTimeout(autoResize, 0);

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
        if (inputAreaClass().includes('bottom')) {
          setRememberedInputState('bottom');
        } else if (inputAreaClass().includes('centered')) {
          setRememberedInputState('centered');
        }
        setInputAreaClass('');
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
          setInputAreaClass(remembered);
          setRememberedInputState(null);
        }
        setMobileInputOpen(false);
        document.body.classList.remove('mobile-input-open');
        // Reset textarea height when closing modal
        if (textareaRef) {
          textareaRef.style.height = 'auto';
        }
        // Reset iOS zoom
        resetIOSZoom();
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
          document.body.classList.remove('mobile-input-open');
          // Reset textarea height when closing modal
          if (textareaRef) {
            textareaRef.style.height = 'auto';
          }
          resetIOSZoom();
        }}
      />
      <div
        id="input-area"
        classList={{
          [inputAreaClass()]: true,
          'mobile-input-modal': mobileInputOpen(),
        }}
      >
        <Show when={inputAreaClass() === 'centered'}>
          <div id="input-quote">What would you like to conceptualise?</div>
        </Show>
        <form id="input-form" onSubmit={handleSubmit}>
          <Show when={!turnstileDisabled}>
            <div
              id="turnstile-widget"
              class="cf-turnstile"
              data-sitekey="0x4AAAAAACV4u6dlmgHfqiIQ"
              data-callback="onTurnstileSuccess"
              data-theme="dark"
              data-size="compact"
            />
          </Show>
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
