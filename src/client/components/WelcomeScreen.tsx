import { type Component, Show } from "solid-js";
import { sendMessage } from "../utils/api";
import {
  setInputAreaClass,
  setRememberedInputState,
  setMobileInputOpen,
  setIsLoading,
  inputValue,
  welcomeHidden,
  setWelcomeHidden,
} from "../stores/appStore";
import { lakeTahoeFactsPromptTemplate } from "../prompts/lakeTahoeFactsPrompt";

interface ExamplePrompt {
  emoji: string;
  text: string;
  prompt?: string;
}

const examplePrompts: ExamplePrompt[] = [
  { emoji: "🦸", text: "the mcu" },
  { emoji: "🔐", text: "access control" },
  {
    emoji: "🏔️",
    text: "lake tahoe",
    prompt: lakeTahoeFactsPromptTemplate || "lake tahoe facts",
  },
];

const WelcomeScreen: Component = () => {
  const handlePromptClick = async (prompt: string) => {
    setWelcomeHidden(true);
    setInputAreaClass("bottom");
    setRememberedInputState("bottom");
    setMobileInputOpen(false);
    document.body.classList.remove("mobile-input-open");

    setIsLoading(true);
    try {
      await sendMessage(prompt);
    } finally {
      setIsLoading(false);
    }
  };

  const isVisible = () => !welcomeHidden() && !inputValue().trim();

  return (
    <div class="welcome-screen" classList={{ hidden: !isVisible() }}>
      <h1 class="welcome-heading">Help me to conceptualise...</h1>

      <div class="welcome-prompts">
        {examplePrompts.map((prompt) => (
          <button
            class="welcome-prompt-card"
            onClick={() => handlePromptClick(prompt.prompt ?? prompt.text)}
          >
            <span class="welcome-prompt-emoji">{prompt.emoji}</span>
            <span class="welcome-prompt-text">{prompt.text}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

export default WelcomeScreen;
