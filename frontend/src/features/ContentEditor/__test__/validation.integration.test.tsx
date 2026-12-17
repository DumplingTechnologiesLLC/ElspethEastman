import { expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { mockServices } from '../../../../../test/mockServices';
import { toImageUse } from '../../../application/mappers/contentMedia';
import { aPageDTO, anImageUseDTO } from '../../../../../test/contentFixtures';
import { toContentFailure } from '../../../application/mappers/contentFailure';
import {
  actionFields,
  emptyDraft,
  imageFields,
  validateDraft,
} from '../../../application/services/editing/draft';
import { ContentEditorWired } from '../ContentEditor.wired';

function renderDraft() {
  const { services, editor } = mockServices();
  const image = toImageUse(anImageUseDTO());
  const draft = {
    ...emptyDraft('Edit', [
      ...actionFields({ label: 'Reel', href: '', isExternal: true }, false),
      ...imageFields(image),
    ]),
    image: { asset: image.asset, required: false },
    rows: {
      title: 'Details',
      max: 2,
      requiredKeys: [],
      items: [
        { key: 'outlet', label: 'Outlet', value: 'Magazine' },
        { key: 'detail', label: 'Format', value: '' },
      ],
    },
  };
  editor.publish({ ...editor.getSnapshot(), draft });
  render(
    <ContentEditorWired
      services={services}
      pageId={aPageDTO('voiceover').id}
    />,
  );
  return { editor, draft };
}

it.each([
  ['primary_action.label', 'Action label'],
  ['primary_action.url', 'Action URL'],
  ['link.label', 'Action label'],
  ['link.url', 'Action URL'],
  ['artwork.alt_text', 'Image alt text'],
  ['artwork.caption', 'Image caption'],
  ['credit', 'New image credit'],
  ['source_url', 'New image source URL'],
  ['file', 'Choose image'],
  ['image.asset_id', 'Choose image'],
  ['artwork.asset_id', 'Choose image'],
  ['facts.0.label', 'Row 1 label *'],
  ['facts.1.value', 'Row 2 value *'],
  ['metadata.0.value', 'Row 1 value *'],
  ['metadata.1.label', 'Row 2 label *'],
])('focuses and describes only the input for %s', (path, label) => {
  const { editor } = renderDraft();
  const error = toContentFailure(400, {
    detail: 'Please correct the highlighted fields.',
    fields: { [path]: ['Invalid field'], form: ['Check this draft.'] },
  });
  act(() => editor.publish({ ...editor.getSnapshot(), error }));
  const control = screen.getByLabelText(label);
  expect(control).toHaveFocus();
  expect(control).toHaveAccessibleDescription('Invalid field');
  expect(control).toHaveAttribute('aria-invalid', 'true');
  expect(
    screen.getByRole('dialog').querySelectorAll('[aria-invalid="true"]'),
  ).toHaveLength(1);
  expect(screen.getByRole('alert')).toHaveTextContent('Check this draft.');
  act(() => editor.publish({ ...editor.getSnapshot(), error: null }));
  expect(control).toHaveAttribute('aria-invalid', 'false');
  expect(control).not.toHaveAttribute('aria-describedby');
});

it('marks only the missing parts of incomplete actions and rows', () => {
  const { editor, draft } = renderDraft();
  act(() =>
    editor.publish({ ...editor.getSnapshot(), error: validateDraft(draft) }),
  );
  expect(screen.getByLabelText('Action URL')).toHaveFocus();
  expect(screen.getByLabelText('Action label')).not.toBeInvalid();
  expect(screen.getByLabelText('Row 2 label *')).not.toBeInvalid();
  expect(screen.getByLabelText('Row 2 value *')).toHaveAccessibleDescription(
    'Each row needs a label and value.',
  );
});
