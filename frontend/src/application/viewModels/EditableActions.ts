export interface EditableActions {
  readonly disabled: boolean;
  readonly edit: () => void;
  readonly remove: (() => void) | null;
  readonly order: EditableOrderActions | null;
  readonly feature: {
    readonly label: string;
    readonly apply: () => Promise<void>;
  } | null;
}
export interface EditableOrderActions {
  readonly scope: string;
  readonly id: string;
  readonly up: (() => void) | null;
  readonly down: (() => void) | null;
  readonly drop: (sourceId: string, side: 'before' | 'after') => void;
}
