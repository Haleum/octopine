# Octopine LLM

A modern Llama-3 style decoder-only Transformer built from scratch in PyTorch featuring **RMSNorm**, **RoPE**, **Grouped-Query Attention (GQA)** with SDPA, **SwiGLU**, weight tying, and a two-stage Pretraining + SFT pipeline.

## Quickstart
```bash
python3 octopine-llm/train.py --fast
python3 octopine-llm/chat.py --prompt "Who are you?"
```

## Scaling Up on GPU (Colab / Kaggle)
1. Place a large plain-text corpus at `octopine-llm/data.txt` (e.g., TinyStories, OpenWebText, or domain docs).
2. Place instruction pairs at `octopine-llm/sft_data.jsonl` with JSON lines:
   `{"system": "...", "user": "...", "assistant": "..."}`
3. Run full training (automatically uses CUDA/MPS when available):
   ```bash
   python3 octopine-llm/train.py --data octopine-llm/data.txt --sft-data octopine-llm/sft_data.jsonl
   ```
4. Chat interactively:
   ```bash
   python3 octopine-llm/chat.py
   ```
