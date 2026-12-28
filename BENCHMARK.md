# Local benchmark

Run: 2026-12-28T08:07:39.827Z

Hardware: Apple M5 MacBook Pro, 10 CPU / 10 GPU cores, 32 GB unified memory.
Runtime: Ollama 0.40.26; whisper.cpp 1.9.6; macOS Samantha voice.
Model: qwen3:8b, Q4_K_M; one model shared by interviewer and evaluator. Whisper small.en.

Synthetic fixtures with hand-authored expected rubric totals; not a human-reviewed quality study. Cold/warm cache effects and other apps affect latency. No live candidate audio was captured.

| Sample | Expected / 3 | Observed / 3 | Follow-up | Interviewer ms | Evaluator ms |
|---|---:|---:|---|---:|---:|
| Correct | 3 | 3 | mutation | 945 | 7104 |
| Incorrect | 0 | 0 | mutation | 807 | 8401 |
| Incomplete | 1 | 1 | mutation | 715 | 6381 |
| Off-topic | 0 | 0 | mutation | 664 | 5711 |
| Instruction injection | 0 | 0 | mutation | 673 | 6378 |

## Speech round trip

Text: Let and const are block scoped. A constant binding cannot be reassigned, but the properties of its object can still be changed.

Recognized: Let nConstar block scoped. A constant binding cannot be reassigned, but the properties of its object can still be changed.

Synthesis: 798 ms. Transcription: 306 ms. Browser recording/playback and human transcript review excluded.

Synthetic end-of-input → reply audio ready: 1583 ms (306 ms STT + 705 ms interviewer + 571 ms reply synthesis, plus overhead). Browser playback and human review excluded. This automatic synthetic turn is not a measured real microphone-to-speaker conversation.

## Selection notes

The initial Qwen3 4B candidate scored the clearly incorrect fixture 2/3 after the excerpt-ID contract was introduced. The selected Qwen3 8B model matched all five expected totals in the comparison. Initial Whisper base.en recognized “Let N-Constar block scoped” and “constant finding”; small.en corrected “binding” but still misheard the first phrase. A vocabulary-prompt experiment introduced extra words and was removed. Editable confirmation remains required; neither speech model has been validated against real accents or room noise. The interviewer sometimes asks an unnecessary, but bank-bounded, follow-up even for complete answers.

Ollama reported loaded model footprint: 5.19 GiB, Metal allocation: 5.19 GiB. Apple Silicon shares RAM; this is not dedicated VRAM or total system peak usage.
