import argparse
import torch
from model import ModelConfig, OctopineLLM, Tokenizer


def get_device() -> torch.device:
    if torch.cuda.is_available():
        return torch.device("cuda")
    if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


def reply(model, tok, device, prompt: str, system: str, max_tokens: int, temp: float, top_k: int, top_p: float) -> str:
    formatted = f"<|system|>\n{system}\n<|user|>\n{prompt}\n<|assistant|>\n"
    ids = tok.encode(formatted)
    x = torch.tensor([ids], dtype=torch.long, device=device)
    out = model.generate(x, max_new_tokens=max_tokens, temperature=temp, top_k=top_k, top_p=top_p, eos_id=tok.eos_id)
    new_ids = out[0, len(ids):].tolist()
    if tok.eos_id in new_ids:
        new_ids = new_ids[: new_ids.index(tok.eos_id)]
    return tok.decode(new_ids).strip()


def main():
    p = argparse.ArgumentParser(description="Chat with Octopine LLM")
    p.add_argument("--ckpt", type=str, default="octopine-llm/octopine_sft.pt")
    p.add_argument("--prompt", type=str, default=None, help="One-shot prompt")
    p.add_argument("--system", type=str, default="You are Octopine, a helpful AI assistant.")
    p.add_argument("--max-tokens", type=int, default=80)
    p.add_argument("--temp", type=float, default=0.7)
    p.add_argument("--top-k", type=int, default=40)
    p.add_argument("--top-p", type=float, default=0.9)
    args = p.parse_args()
    device = get_device()
    ckpt = torch.load(args.ckpt, map_location=device, weights_only=False)
    tok = Tokenizer(use_tiktoken=(ckpt.get("backend", "byte") == "tiktoken"))
    cfg = ModelConfig(**ckpt["config"])
    model = OctopineLLM(cfg).to(device)
    model.load_state_dict(ckpt["model"])
    if args.prompt is not None:
        print(reply(model, tok, device, args.prompt, args.system, args.max_tokens, args.temp, args.top_k, args.top_p))
        return
    print("Octopine LLM ready. Type quit or exit to stop.")
    while True:
        try:
            q = input("You: ").strip()
        except (EOFError, KeyboardInterrupt):
            break
        if not q or q.lower() in {"quit", "exit"}:
            break
        print("Octopine:", reply(model, tok, device, q, args.system, args.max_tokens, args.temp, args.top_k, args.top_p))


if __name__ == "__main__":
    main()
