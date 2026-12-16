import type { Link } from '../../domain/models/Link';
import type { ImageView } from './PageElements';
import type { EditableActions } from './EditableActions';
export interface WorkEntryView {
  readonly id: string;
  readonly title: string;
  readonly eyebrow: string;
  readonly category?: string | null;
  readonly description: string;
  readonly image: Omit<ImageView, 'actions'> | null;
  readonly metadata: readonly {
    readonly key: string;
    readonly label: string;
    readonly value: string;
  }[];
  readonly action: Link | null;
  readonly publication: string | null;
  readonly badge: string | null;
  readonly actions: EditableActions | null;
}
