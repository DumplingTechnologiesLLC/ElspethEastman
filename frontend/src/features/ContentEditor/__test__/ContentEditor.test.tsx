import { expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ContentEditor } from '../ContentEditor.presentational';
import { editorView } from '../ContentEditor.stories';
import { EditorFieldKey as Key } from '../../../domain/models/ContentEditor';

it('delegates field, row, image, submit, cancel, and delete-intent interactions', () => {
  const change = vi.fn(),
    changeRow = vi.fn(),
    moveRow = vi.fn(),
    selectImage = vi.fn(),
    save = vi.fn(),
    cancel = vi.fn(),
    confirmDelete = vi.fn(),
    removeImage = vi.fn(),
    removeRow = vi.fn(),
    addRow = vi.fn();
  const view = render(
    <ContentEditor
      {...editorView}
      change={change}
      changeRow={changeRow}
      moveRow={moveRow}
      selectImage={selectImage}
      save={save}
      cancel={cancel}
      confirmDelete={confirmDelete}
      removeImage={removeImage}
      removeRow={removeRow}
      addRow={addRow}
    />,
  );
  fireEvent.change(screen.getByLabelText('Title *'), {
    target: { value: 'New title' },
  });
  expect(change).toHaveBeenCalledWith(Key.Title, 'New title');
  fireEvent.change(screen.getByLabelText('Row 1 label *'), {
    target: { value: 'Publication' },
  });
  fireEvent.change(screen.getByLabelText('Row 2 value *'), {
    target: { value: 'Video call' },
  });
  expect(changeRow).toHaveBeenCalledWith('outlet', 'label', 'Publication');
  expect(changeRow).toHaveBeenCalledWith('detail-1', 'value', 'Video call');
  fireEvent.click(screen.getByLabelText('Move row 1 down'));
  fireEvent.click(screen.getByLabelText('Move row 2 up'));
  expect(moveRow.mock.calls).toEqual([
    ['outlet', 1],
    ['detail-1', -1],
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove row 2' }));
  expect(addRow).toHaveBeenCalledOnce();
  expect(removeRow).toHaveBeenCalledWith('detail-1');
  fireEvent.click(screen.getByRole('button', { name: 'Remove image' }));
  expect(removeImage).toHaveBeenCalledOnce();
  const input = screen.getByLabelText('Choose image');
  const file = new File(['image'], 'image.png', { type: 'image/png' });
  fireEvent.change(input, { target: { files: [file] } });
  expect(selectImage).toHaveBeenCalledWith(file);
  fireEvent.change(input, { target: { files: [] } });
  fireEvent.change(input, { target: { files: null } });
  expect(selectImage).toHaveBeenCalledOnce();
  fireEvent.submit(view.container.querySelector('form')!);
  expect(save).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Delete item' }));
  expect(confirmDelete).toHaveBeenCalledWith(true);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(cancel).toHaveBeenCalledOnce();
});

it('blocks all dismissal paths during publication and deletion, then allows cancellation again', () => {
  const cancel = vi.fn();
  const view = render(<ContentEditor {...editorView} cancel={cancel} saving />);
  const dialog = screen.getByRole('dialog');
  const close = screen.getByRole('button', { name: 'Close editor' });
  const dismiss = screen.getByRole('button', { name: 'Cancel' });
  expect(dismiss).toBeDisabled();
  fireEvent.click(dismiss);
  expect(close).toBeDisabled();
  fireEvent.click(close);
  fireEvent.pointerDown(dialog, { button: 0 });
  fireEvent.click(dialog);
  expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(
    false,
  );
  view.rerender(
    <ContentEditor {...editorView} saving confirmingDelete cancel={cancel} />,
  );
  expect(close).toBeDisabled();
  fireEvent.pointerDown(dialog, { button: 0 });
  fireEvent.click(dialog);
  expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(
    false,
  );
  expect(cancel).not.toHaveBeenCalled();
  view.rerender(<ContentEditor {...editorView} cancel={cancel} />);
  expect(close).toBeEnabled();
  fireEvent.click(close);
  expect(cancel).toHaveBeenCalledOnce();
});

it('renders busy, empty, validation and confirmation states without owning business transitions', () => {
  const remove = vi.fn(),
    confirmDelete = vi.fn();
  const view = render(<ContentEditor {...editorView} saving uploading />);
  expect(screen.getByRole('button', { name: 'Publishing…' })).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Uploading image');
  view.rerender(
    <ContentEditor
      {...editorView}
      confirmingDelete
      remove={remove}
      confirmDelete={confirmDelete}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Keep item' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
  expect(confirmDelete).toHaveBeenCalledWith(false);
  expect(remove).toHaveBeenCalledOnce();
  view.rerender(<ContentEditor {...editorView} confirmingDelete saving />);
  expect(screen.getByRole('button', { name: 'Deleting…' })).toBeDisabled();
  const form = {
    ...editorView.form,
    canDelete: false,
    image: { file: undefined, url: null, required: false, error: '' },
    rows: { ...editorView.form.rows, canAdd: false },
    fields: editorView.form.fields.map((item) => ({
      ...item,
      error: 'Required',
    })),
  };
  view.rerender(
    <ContentEditor {...editorView} form={form} errors={['Invalid']} />,
  );
  expect(document.activeElement).toBe(screen.getByLabelText('Title *'));
  expect(screen.getByRole('alert')).toHaveTextContent('Invalid');
  expect(screen.getByRole('button', { name: 'Add row' })).toBeDisabled();
  expect(
    screen.queryByRole('button', { name: 'Delete item' }),
  ).not.toBeInTheDocument();
  view.rerender(
    <ContentEditor
      {...editorView}
      form={{ ...form, image: null, rows: null, fields: [] }}
      errors={[]}
    />,
  );
  view.rerender(
    <ContentEditor
      {...editorView}
      form={{ ...form, image: null, rows: null, fields: [] }}
      errors={['Other error']}
    />,
  );
  expect(screen.getByRole('alert')).toHaveTextContent('Other error');
  view.rerender(<ContentEditor {...editorView} form={null} errors={[]} />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  view.rerender(
    <ContentEditor {...editorView} form={null} errors={['Closed']} />,
  );
});

it('keeps every Storybook callback runnable without application services', async () => {
  editorView.change();
  editorView.cancel();
  editorView.addRow();
  editorView.changeRow();
  editorView.removeRow();
  editorView.moveRow();
  editorView.removeImage();
  editorView.confirmDelete();
  await editorView.save();
  await editorView.remove();
  editorView.selectImage();
});

it('renders the locked upload attribution boundary and allows replacement metadata after removal', () => {
  const title = editorView.form.fields[0]!;
  const fields = [
    title,
    {
      ...title,
      key: Key.Credit,
      label: 'New image credit',
      value: 'Photographer',
      disabled: true,
    },
    {
      ...title,
      key: Key.SourceUrl,
      label: 'New image source URL',
      value: 'https://example.invalid/photo',
      disabled: true,
    },
  ];
  const props = { ...editorView, form: { ...editorView.form, fields } };
  const view = render(<ContentEditor {...props} uploading />);
  expect(screen.getByLabelText('New image credit *')).toBeDisabled();
  expect(screen.getByLabelText('New image source URL *')).toBeDisabled();
  expect(screen.getByLabelText('Title *')).toBeEnabled();
  view.rerender(<ContentEditor {...props} attributionLocked />);
  expect(screen.getByLabelText('Choose image')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Remove image' })).toBeEnabled();
  expect(
    screen.getByText(/Credit and source were saved with this upload/),
  ).toBeVisible();
  expect(screen.getByLabelText('New image credit *')).toBeDisabled();
  view.rerender(
    <ContentEditor
      {...props}
      form={{
        ...props.form,
        fields: fields.map((item) => ({ ...item, disabled: false })),
      }}
    />,
  );
  expect(screen.getByLabelText('Choose image')).toBeEnabled();
  expect(screen.getByLabelText('New image credit *')).toBeEnabled();
  expect(
    screen.queryByText(/Credit and source were saved with this upload/),
  ).not.toBeInTheDocument();
});

it('blocks an incomplete date even after cancelling deletion, but allows an intentional clear', () => {
  const save = vi.fn();
  const form = {
    ...editorView.form,
    fields: [
      {
        ...editorView.form.fields[0]!,
        key: Key.PublishedAt,
        kind: 'datetime-local' as const,
        label: 'Published at (UTC)',
        required: false,
        value: '',
      },
    ],
  };
  const props = { ...editorView, form, save };
  const view = render(<ContentEditor {...props} />);
  const date = screen.getByLabelText<HTMLInputElement>('Published at (UTC)');
  const report = vi.spyOn(date, 'reportValidity');
  // jsdom cannot represent an unfinished segment in the native date picker.
  const incomplete = vi
    .spyOn(date.validity, 'badInput', 'get')
    .mockReturnValue(true);
  view.rerender(<ContentEditor {...props} confirmingDelete />);
  expect(date).toBeDisabled();
  expect(date).not.toBeVisible();
  view.rerender(<ContentEditor {...props} />);
  expect(screen.getByLabelText('Published at (UTC)')).toBe(date);
  const publish = screen.getByRole('button', { name: 'Publish changes' });
  fireEvent.click(publish);
  expect(report).toHaveBeenCalledOnce();
  expect(save).not.toHaveBeenCalled();
  incomplete.mockReturnValue(false);
  fireEvent.click(publish);
  expect(save).toHaveBeenCalledOnce();
});

it('returns focus to the current error on every failed attempt and handles form-wide failures', () => {
  const view = render(<ContentEditor {...editorView} errors={['Conflict']} />);
  expect(screen.getByRole('alert')).toHaveFocus();
  screen.getByRole('button', { name: 'Publish changes' }).focus();
  view.rerender(<ContentEditor {...editorView} errors={['Conflict']} />);
  expect(screen.getByRole('alert')).toHaveFocus();
});

it('identifies the saved record, focuses Keep item, and backs out of confirmation without dismissal', () => {
  const confirmDelete = vi.fn(),
    cancel = vi.fn();
  const props = { ...editorView, confirmDelete, cancel };
  const view = render(<ContentEditor {...props} confirmingDelete />);
  expect(screen.getByText(/Delete “Collab @TheNormiesTV”/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Keep item' })).toHaveFocus();
  fireEvent(
    screen.getByRole('dialog'),
    new Event('cancel', { cancelable: true }),
  );
  expect(confirmDelete).toHaveBeenCalledWith(false);
  expect(cancel).not.toHaveBeenCalled();
  view.rerender(<ContentEditor {...props} />);
  expect(screen.getByRole('button', { name: 'Delete item' })).toHaveFocus();
});

it('keeps the draft editable but pauses submit and deletion until the editor session recovers', async () => {
  const retry = vi.fn();
  const save = vi.fn();
  const check = { paused: true, verification: 'unavailable' as const, retry };
  const view = render(
    <ContentEditor {...editorView} check={check} save={save} />,
  );
  const publish = screen.getByRole('button', { name: 'Publish changes' });
  expect(publish).toBeDisabled();
  fireEvent.submit(publish.closest('form')!);
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Retry session check' }));
  expect(retry).toHaveBeenCalledOnce();
  view.rerender(
    <ContentEditor
      {...editorView}
      check={{ ...check, verification: 'checking' }}
      confirmingDelete
    />,
  );
  expect(screen.getByRole('status')).toHaveTextContent('Checking');
  expect(
    screen.getByRole('button', { name: 'Delete permanently' }),
  ).toBeDisabled();
  await editorView.check.retry();
});
