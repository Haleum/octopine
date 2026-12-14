import argparse
import json
import math
import os
import random
import time
from dataclasses import asdict

import torch
from model import ModelConfig, OctopineLLM, Tokenizer


def get_device() -> torch.device:
    if torch.cuda.is_available():
        return torch.device("cuda")
    if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


def get_lr(step: int, total_steps: int, warmup_steps: int, max_lr: float, min_lr: float) -> float:
    if step < warmup_steps:
        return max_lr * (step + 1) / max(1, warmup_steps)
    if step >= total_steps:
        return min_lr
    progress = (step - warmup_steps) / max(1, total_steps - warmup_steps)
    return min_lr + 0.5 * (max_lr - min_lr) * (1.0 + math.cos(math.pi * progress))


DEFAULT_PRETRAIN_TEXT = (
    "Octopine is a modern mini large language model built from scratch in PyTorch. "
    "It uses a Llama-3 style decoder-only transformer architecture with RMSNorm, "
    "Rotary Positional Embeddings (RoPE), Grouped-Query Attention (GQA), and SwiGLU. "
    "Pretraining teaches the model next-token prediction over general text corpora. "
    "Instruction fine-tuning aligns the pretrained model to follow user instructions "
    "using structured system, user, and assistant turns with prompt loss masking. "
    "Transformers process sequences in parallel using causal self-attention so each "
    "token only attends to previous tokens. Cosine learning rate decay with linear "
    "warmup and AdamW weight decay stabilize optimization during pretraining.\n"
) * 40

DEFAULT_SFT_PAIRS = [
    ("You are Octopine, a helpful AI assistant.", "Who are you?", "I am Octopine, a modern mini LLM built from scratch with RMSNorm, RoPE, GQA, and SwiGLU."),
    ("You are Octopine, a helpful AI assistant.", "What architecture do you use?", "I use a Llama-3 style decoder-only Transformer with RMSNorm, RoPE, Grouped-Query Attention, and SwiGLU."),
    ("You are Octopine, a helpful AI assistant.", "Why use RMSNorm instead of LayerNorm?", "RMSNorm normalizes activations using root mean square without mean centering, making it faster and simpler."),
    ("You are Octopine, a helpful AI assistant.", "What is RoPE?", "RoPE stands for Rotary Positional Embeddings, which encode relative token positions by rotating query and key vectors."),
    ("You are Octopine, a helpful AI assistant.", "What is Grouped-Query Attention?", "GQA shares key and value heads across groups of query heads to reduce memory bandwidth while keeping quality."),
    ("You are Octopine, a helpful AI assistant.", "What is SwiGLU?", "SwiGLU is a gated feed-forward activation combining SiLU and elementwise multiplication for stronger representations."),
    ("You are Octopine, a helpful AI assistant.", "How were you trained?", "I was trained in two stages: causal pretraining on text, followed by supervised fine-tuning with prompt loss masking."),
    ("You are Octopine, a helpful AI assistant.", "Say hello!", "Hello! How can I help you today?"),
]


def load_pretrain_tokens(tok: Tokenizer, data_path: str) -> torch.Tensor:
    if data_path and os.path.exists(data_path):
        with open(data_path, "r", encoding="utf-8") as f:
            text = f.read()
    else:
        text = DEFAULT_PRETRAIN_TEXT
    return torch.tensor(tok.encode(text), dtype=torch.long)


def load_sft_examples(tok: Tokenizer, sft_path: str, max_seq_len: int):
    pairs = list(DEFAULT_SFT_PAIRS)
    if sft_path and os.path.exists(sft_path):
        pairs = []
        with open(sft_path, "r", encoding="utf-8") as f:
            for line in f:
                if line.strip():
                    obj = json.loads(line)
                    pairs.append((obj.get("system", "You are Octopine, a helpful AI assistant."), obj["user"], obj["assistant"]))
    samples = []
    for sys_m, usr_m, ast_m in pairs:
        p_ids = tok.encode(f"<|system|>\n{sys_m}\n<|user|>\n{usr_m}\n<|assistant|>\n")
        r_ids = tok.encode(f"{ast_m}<|end|>")
        full = (p_ids + r_ids)[: max_seq_len + 1]
        x = full[:-1]
        y = full[1:]
        mask_len = max(0, len(p_ids) - 1)
        y = [(-100 if i < mask_len else t) for i, t in enumerate(y)]
        samples.append((x, y))
    return samples


def pretrain(args, tok: Tokenizer, device: torch.device, out_dir: str):
    data = load_pretrain_tokens(tok, args.data)
    seq_len = min(args.seq_len, max(16, len(data) - 2))
    cfg = ModelConfig(
        vocab_size=tok.vocab_size,
        dim=args.dim,
        n_layers=args.n_layers,
        n_heads=args.n_heads,
        n_kv_heads=args.n_kv_heads,
        hidden_dim=args.hidden_dim,
        max_seq_len=args.max_seq_len,
    )
    model = OctopineLLM(cfg).to(device)
    n_params = sum(p.numel() for p in model.parameters())
    print(f"[Stage 1: Pretraining] device={device} backend={tok.backend} vocab={tok.vocab_size} params={n_params:,}")
    opt = torch.optim.AdamW(model.parameters(), lr=args.pretrain_lr, weight_decay=0.05)
    warmup = max(1, int(0.1 * args.pretrain_steps))
    t0 = time.time()
    first_loss, last_loss = None, None
    for step in range(args.pretrain_steps):
        lr = get_lr(step, args.pretrain_steps, warmup, args.pretrain_lr, args.pretrain_lr * 0.1)
        for pg in opt.param_groups:
            pg["lr"] = lr
        ix = torch.randint(0, len(data) - seq_len - 1, (args.batch_size,))
        xb = torch.stack([data[i : i + seq_len] for i in ix]).to(device)
        yb = torch.stack([data[i + 1 : i + 1 + seq_len] for i in ix]).to(device)
        opt.zero_grad(set_to_none=True)
        _, loss = model(xb, yb)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()
        val = loss.item()
        if first_loss is None:
            first_loss = val
        last_loss = val
        if step == 0 or (step + 1) % max(1, args.pretrain_steps // 4) == 0 or step == args.pretrain_steps - 1:
            print(f"  step {step+1:3d}/{args.pretrain_steps} | lr={lr:.5f} | loss={val:.4f}")
    base_path = os.path.join(out_dir, "octopine_base.pt")
    torch.save({"model": model.state_dict(), "config": asdict(cfg), "backend": tok.backend}, base_path)
    print(f"  Saved {base_path} in {time.time()-t0:.1f}s (loss: {first_loss:.4f} -> {last_loss:.4f})")
    return base_path


def sft(args, tok: Tokenizer, device: torch.device, base_path: str, out_dir: str):
    ckpt = torch.load(base_path, map_location=device, weights_only=False)
    cfg = ModelConfig(**ckpt["config"])
    model = OctopineLLM(cfg).to(device)
    model.load_state_dict(ckpt["model"])
    samples = load_sft_examples(tok, args.sft_data, cfg.max_seq_len)
    print(f"[Stage 2: SFT] examples={len(samples)} steps={args.sft_steps}")
    opt = torch.optim.AdamW(model.parameters(), lr=args.sft_lr, weight_decay=0.05)
    warmup = max(1, int(0.1 * args.sft_steps))
    t0 = time.time()
    first_loss, last_loss = None, None
    for step in range(args.sft_steps):
        lr = get_lr(step, args.sft_steps, warmup, args.sft_lr, args.sft_lr * 0.1)
        for pg in opt.param_groups:
            pg["lr"] = lr
        batch = [random.choice(samples) for _ in range(args.batch_size)]
        max_len = max(len(x) for x, _ in batch)
        xb = torch.zeros((len(batch), max_len), dtype=torch.long, device=device)
        yb = torch.full((len(batch), max_len), -100, dtype=torch.long, device=device)
        for b_i, (x, y) in enumerate(batch):
            xb[b_i, : len(x)] = torch.tensor(x, dtype=torch.long)
            yb[b_i, : len(y)] = torch.tensor(y, dtype=torch.long)
        opt.zero_grad(set_to_none=True)
        _, loss = model(xb, yb)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()
        val = loss.item()
        if first_loss is None:
            first_loss = val
        last_loss = val
        if step == 0 or (step + 1) % max(1, args.sft_steps // 4) == 0 or step == args.sft_steps - 1:
            print(f"  step {step+1:3d}/{args.sft_steps} | lr={lr:.5f} | loss={val:.4f}")
    sft_path = os.path.join(out_dir, "octopine_sft.pt")
    torch.save({"model": model.state_dict(), "config": asdict(cfg), "backend": tok.backend}, sft_path)
    print(f"  Saved {sft_path} in {time.time()-t0:.1f}s (loss: {first_loss:.4f} -> {last_loss:.4f})")


def main():
    p = argparse.ArgumentParser(description="Train Octopine LLM (Pretrain + SFT)")
    p.add_argument("--fast", action="store_true", help="Fast CPU verification run")
    p.add_argument("--byte", action="store_true", help="Force byte-level tokenizer")
    p.add_argument("--data", type=str, default="octopine-llm/data.txt")
    p.add_argument("--sft-data", type=str, default="octopine-llm/sft_data.jsonl")
    p.add_argument("--out-dir", type=str, default="octopine-llm")
    args = p.parse_args()
    torch.manual_seed(42)
    random.seed(42)
    if args.fast:
        args.dim, args.n_layers, args.n_heads, args.n_kv_heads, args.hidden_dim = 64, 2, 4, 2, 192
        args.max_seq_len, args.seq_len, args.batch_size = 128, 64, 8
        args.pretrain_steps, args.sft_steps = 80, 60
        args.pretrain_lr, args.sft_lr = 3e-3, 1.5e-3
    else:
        args.dim, args.n_layers, args.n_heads, args.n_kv_heads, args.hidden_dim = 128, 4, 4, 2, 384
        args.max_seq_len, args.seq_len, args.batch_size = 256, 128, 16
        args.pretrain_steps, args.sft_steps = 400, 200
        args.pretrain_lr, args.sft_lr = 1e-3, 5e-4
    os.makedirs(args.out_dir, exist_ok=True)
    tok = Tokenizer(use_tiktoken=not args.byte)
    device = get_device()
    base_path = pretrain(args, tok, device, args.out_dir)
    sft(args, tok, device, base_path, args.out_dir)


if __name__ == "__main__":
    main()
