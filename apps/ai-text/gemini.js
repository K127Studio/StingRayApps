const failForGood = (message) => Object.assign(new Error(message), { retry: false });

/** Gemini 3.5 and later ignore the temperature, and may refuse it one day: only older models get it. */
const hasTemperature = (model) => /^gemini-(1\.|2\.|3-|3\.[01]-)/.test(model);

const MOODS = [
  [0.4, "Be plain and predictable: common words, no figures of speech."],
  [0.8, "Be sober, with little decoration."],
  [1.2, ""],
  [1.6, "Be creative: look for an unusual angle and vivid images."],
  [Infinity, "Be very creative: surprise the reader with original ideas, images and rhythm."],
];
export const mood = (temperature) => MOODS.find(([max]) => temperature <= max)[1];

/** Asks for a JSON object with these keys, all text. */
export async function ask({ settings, services }, { prompt, input, keys, temperature }) {
  const res = await services.fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": settings.apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: prompt }] },
      contents: [{ role: "user", parts: [{ text: JSON.stringify(input) }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: { type: "OBJECT", properties: Object.fromEntries(keys.map((k) => [k, { type: "STRING" }])), required: keys },
        ...(hasTemperature(settings.model) ? { temperature } : {}),
      },
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = `Gemini: ${json.error?.message ?? `HTTP ${res.status}`}`;
    // Busy or over quota: worth another try. A wrong key or model is not.
    throw res.status === 429 || res.status >= 500 ? new Error(message) : failForGood(message);
  }
  if (json.promptFeedback?.blockReason) throw failForGood(`Gemini refused the request (${json.promptFeedback.blockReason})`);
  const candidate = json.candidates?.[0];
  if (candidate?.finishReason !== "STOP") throw new Error(`Gemini stopped early (${candidate?.finishReason ?? "no answer"})`);
  let answer;
  try {
    answer = JSON.parse((candidate.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join(""));
  } catch {
    throw new Error("Gemini did not answer with valid JSON");
  }
  for (const k of keys) if (typeof answer?.[k] !== "string" || !answer[k].trim()) throw new Error(`Gemini left out the ${k}`);
  return Object.fromEntries(keys.map((k) => [k, answer[k].trim()]));
}
