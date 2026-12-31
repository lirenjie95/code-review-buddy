import type { AgentOption } from "../../adapters/agents/agent";
import type { Detection } from "../../adapters/agents/registry";
import { create } from "../dom";
import type { AgentForm, ToExtension } from "./protocol";

const LABELS: Record<AgentOption, string> = {
  path: "Path",
  settings: "Settings",
  model: "Model",
  effort: "Effort",
};

const PLACEHOLDERS: Record<AgentOption, string> = {
  path: "", // Set by the detection.
  settings: "Settings file, for example of another model provider",
  model: "CLI default",
  effort: "CLI default",
};

/** One agent: whether it is used, whether it is installed, and its options. */
export class AgentCard {
  readonly element: HTMLElement;
  private readonly radio = create("input");
  private readonly status = create("span", "status");
  private readonly others = create("div", "others");
  private readonly inputs = new Map<AgentOption, HTMLInputElement>();

  constructor(
    private readonly form: AgentForm,
    private readonly post: (message: ToExtension) => void,
  ) {
    const { kind, name, options } = form;
    this.radio.type = "radio";
    this.radio.name = "agent";
    this.radio.addEventListener("change", () => post({ type: "choose", kind }));
    const title = create("label", "title", this.radio, create("span", "name", name), this.status);
    const fields = create("div", "fields", ...options.flatMap((option) => this.field(option)));
    if (!options.includes("model")) {
      fields.append(create("p", "hint", `The model is the one chosen in ${name}.`));
    }
    this.element = create("section", "agent", title, fields);
    this.update(form);
  }

  update({ isChosen, values }: AgentForm): void {
    this.radio.checked = isChosen;
    this.element.classList.toggle("chosen", isChosen);
    for (const [option, input] of this.inputs) {
      if (input !== document.activeElement) input.value = values[option];
    }
  }

  /** Without a detection, it is still running. */
  show(detection: Detection | undefined): void {
    this.status.replaceChildren(...this.describe(detection));
    this.status.classList.toggle("problem", detection?.problem !== undefined);
    const path = this.inputs.get("path");
    if (path) path.placeholder = detection?.path ?? "";
    this.others.replaceChildren(
      ...(detection?.others ?? []).map((other) =>
        this.button(`Use ${other}`, () => this.set(other)),
      ),
    );
  }

  private describe(detection: Detection | undefined): (Node | string)[] {
    if (!detection) return ["Detecting…"];
    const { path, version, problem } = detection;
    if (problem) return [problem];
    if (path) return [version ? `${version} · ${path}` : path];
    const link = create("a", "", "Get it");
    link.href = this.form.website;
    return ["Not found. ", link];
  }

  private field(option: AgentOption): HTMLElement[] {
    const { kind } = this.form;
    const input = create("input");
    input.type = "text";
    input.spellcheck = false;
    input.placeholder = PLACEHOLDERS[option];
    input.addEventListener("change", () =>
      this.post({ type: "set", kind, option, value: input.value.trim() }),
    );
    this.inputs.set(option, input);
    const label = create("label", "field", create("span", "", LABELS[option]), input);
    if (option !== "path" && option !== "settings") return [label];
    const browse = this.button("Browse…", () => this.post({ type: "browse", kind, option }));
    const row = create("div", "file", label, browse);
    return option === "path" ? [row, this.others] : [row];
  }

  private set(path: string): void {
    this.post({ type: "set", kind: this.form.kind, option: "path", value: path });
  }

  private button(text: string, onClick: () => void): HTMLButtonElement {
    const button = create("button", "secondary", text);
    button.type = "button";
    button.addEventListener("click", onClick);
    return button;
  }
}
