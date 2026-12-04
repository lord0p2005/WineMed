import { DISCLAIMER } from "@/lib/constants";

export function Disclaimer() {
  return (
    <footer className="py-5 text-center text-xs text-ink-soft">
      <span aria-hidden="true">⚕️</span> {DISCLAIMER}
    </footer>
  );
}
