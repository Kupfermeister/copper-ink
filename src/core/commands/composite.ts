import type { Command, InkDoc } from '../types.ts';

/** Runs its children in order; undoes them in reverse order. */
export class CompositeCommand implements Command {
  readonly label: string;
  readonly commands: Command[];

  constructor(label: string, commands: Command[]) {
    this.label = label;
    this.commands = commands;
  }

  do(doc: InkDoc): void {
    for (const command of this.commands) command.do(doc);
  }

  undo(doc: InkDoc): void {
    for (let i = this.commands.length - 1; i >= 0; i--) this.commands[i].undo(doc);
  }
}
