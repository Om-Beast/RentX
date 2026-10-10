import { GoogleGenerativeAI } from "@google/generative-ai";
import logger from "../../utils/logger.js";
import { ExternalServiceError } from "../../utils/errors.js";

if (!process.env.GEMINI_API_KEY) {
  logger.warn("GeminiService", "MISSING_API_KEY", {
    message: "GEMINI_API_KEY not set — AI features will be unavailable",
  });
}

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "");
const MODEL_NAME = "gemini-2.5-flash";
const TIMEOUT_MS = 10000;

/**
 * Base function for all Gemini calls.
 * - 10 second timeout (timer is cleaned up on success)
 * - Graceful fallback on failure
 * - JSON output enforced
 * - Input length capped to prevent runaway token usage
 */
const callGemini = async (prompt, fallback = null) => {
  // Cap prompt size to prevent sending huge inputs to the model
  const safePrompt = prompt.length > 4000 ? prompt.substring(0, 4000) : prompt;

  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error("AI request timed out")), TIMEOUT_MS);
  });

  try {
    const model = genAI.getGenerativeModel({
      model: MODEL_NAME,
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.2,
      },
    });

    const result = await Promise.race([
      model.generateContent(safePrompt),
      timeoutPromise,
    ]);

    // Clean up timeout timer — prevents NodeJS handle leak on success
    clearTimeout(timeoutId);

    const text = result.response.text();
    try {
      return JSON.parse(text);
    } catch {
      logger.warn("GeminiService", "JSON_PARSE_FAILED", { snippet: text.substring(0, 100) });
      return fallback !== null ? fallback : { rawResponse: text };
    }
  } catch (err) {
    clearTimeout(timeoutId);
    logger.warn("GeminiService", "AI_CALL_FAILED", { error: err.message });
    if (fallback !== null) return fallback;
    throw new ExternalServiceError("AI service temporarily unavailable", "GEMINI");
  }
};

export default { callGemini };
