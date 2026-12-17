import { useSessionCheck } from '../../hooks/useSessionCheck';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  EditorFieldKey,
  isImageDescription,
} from '../../domain/models/ContentEditor';
import type { ServiceContainer } from '../../composition/ServiceContainer';
import type { PageId } from '../../domain/models/Page';
import { useContentEditorService } from '../../hooks/useContentEditorService';

// Several content types share the same action, image and upload controls.
const aliases: Partial<Record<EditorFieldKey, readonly string[]>> = {
  [EditorFieldKey.ActionLabel]: ['primaryAction.label', 'link.label'],
  [EditorFieldKey.ActionUrl]: ['primaryAction.url', 'link.url'],
  [EditorFieldKey.AltText]: ['artwork.altText'],
  [EditorFieldKey.Caption]: ['artwork.caption'],
  [EditorFieldKey.Credit]: ['credit'],
  [EditorFieldKey.SourceUrl]: ['sourceUrl'],
};

export interface ContentEditorWiring {
  readonly services: ServiceContainer;
  readonly pageId: PageId;
}
export function useContentEditorState(props: ContentEditorWiring) {
  const check = useSessionCheck(props.services);
  const controller = useContentEditorService(props);
  useEffect(() => () => controller.cancel('unmount'), [controller]);
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const {
    draft,
    saving,
    uploading,
    attributionLocked,
    confirmingDelete,
    error,
  } = state;

  const image = draft?.image;
  const emptyOptionalImage =
    image?.asset === null && !image.pending && !image.required;
  const replacing = uploading && image?.asset != null;
  const errors = useMemo(
    () =>
      error === null
        ? []
        : [...new Set([error.detail, ...Object.values(error.fields).flat()])],
    [error],
  );

  function errorFor(...paths: string[]) {
    if (error === null) return '';
    const messages = paths.flatMap((path) => error.fields[path] ?? []);
    return [...new Set(messages)].join(' ');
  }

  function fieldError(key: EditorFieldKey, value: string) {
    const paths = [key, ...(aliases[key] ?? [])];
    // Local validation reports incomplete pairs against the whole action or row.
    if (
      (key === EditorFieldKey.ActionLabel ||
        key === EditorFieldKey.ActionUrl) &&
      value === ''
    )
      paths.push('action');
    return errorFor(...paths);
  }

  function rowError(index: number, part: 'label' | 'value', value: string) {
    const paths = [`metadata.${index}.${part}`, `facts.${index}.${part}`];
    if (value.trim() === '') paths.push(`metadata.${index}`);
    return errorFor(...paths);
  }

  return {
    check,
    form:
      draft === null
        ? null
        : {
            title: draft.title,
            canDelete: draft.canDelete,
            deleteLabel: draft.deleteLabel,
            fields: draft.fields
              .filter(
                (item) => !emptyOptionalImage || !isImageDescription(item.key),
              )
              .map((item) => ({
                ...item,
                disabled: isImageDescription(item.key)
                  ? replacing
                  : (item.key === EditorFieldKey.Credit ||
                      item.key === EditorFieldKey.SourceUrl) &&
                    (uploading || attributionLocked),
                error: fieldError(item.key, item.value),
              })),
            image:
              draft.image === null
                ? null
                : {
                    url: draft.image.asset?.url ?? null,
                    file: draft.image.pending?.file,
                    required: draft.image.required,
                    error: errorFor(
                      'file',
                      'image',
                      'image.assetId',
                      'artwork',
                      'artwork.assetId',
                    ),
                  },
            rows:
              draft.rows === null
                ? null
                : {
                    title: draft.rows.title,
                    canAdd: draft.rows.items.length < draft.rows.max,
                    items: draft.rows.items.map((item, index) => ({
                      ...item,
                      labelError: rowError(index, 'label', item.label),
                      valueError: rowError(index, 'value', item.value),
                      canRemove: !draft.rows!.requiredKeys.includes(item.key),
                      canMoveUp: index > 0,
                      canMoveDown: index < draft.rows!.items.length - 1,
                    })),
                  },
          },
    saving,
    uploading,
    attributionLocked,
    confirmingDelete,
    errors,
    change: controller.change,
    cancel: () => controller.cancel('dismiss'),
    addRow: controller.addRow,
    changeRow: controller.changeRow,
    removeRow: controller.removeRow,
    moveRow: controller.moveRow,
    selectImage: controller.selectImage,
    removeImage: controller.removeImage,
    save: controller.save,
    confirmDelete: controller.confirmDelete,
    remove: controller.remove,
  };
}
