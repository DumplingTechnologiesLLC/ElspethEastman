import { expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Editable } from '../Editable.presentational';
import { editableView } from '../Editable.stories';

it('delegates editor controls, keyboard ordering, and scoped native drag/drop', () => {
  const edit = vi.fn(),
    remove = vi.fn(),
    up = vi.fn(),
    down = vi.fn(),
    drop = vi.fn(),
    feature = vi.fn();
  const actions = {
    ...editableView,
    edit,
    remove,
    feature: { label: 'Feature', apply: feature },
    order: { ...editableView.order!, up, down, drop },
  };
  const view = render(
    <Editable inCollection actions={actions} label="role">
      Role content
    </Editable>,
  );
  for (const name of [
    'Edit role',
    'Delete role',
    'Move role up',
    'Move role down',
    'Feature',
  ])
    fireEvent.click(screen.getByRole('button', { name }));
  for (const command of [edit, remove, up, down, feature])
    expect(command).toHaveBeenCalledOnce();
  const wrapper = view.container.firstElementChild!;
  const data = new Map<string, string>();
  const transfer = {
    setData: (key: string, value: string) => data.set(key, value),
    getData: (key: string) => data.get(key) ?? '',
    effectAllowed: '',
  };
  expect(wrapper).not.toHaveAttribute('draggable');
  fireEvent.dragStart(wrapper, { dataTransfer: transfer });
  expect(data.size).toBe(0);
  const grip = screen.getByTitle('Drag to reorder');
  expect(grip).toHaveAttribute('draggable', 'true');
  fireEvent.dragStart(grip, { dataTransfer: transfer });
  expect(transfer.effectAllowed).toBe('move');
  fireEvent.dragOver(wrapper);
  fireEvent.drop(wrapper, { dataTransfer: transfer });
  expect(drop).toHaveBeenCalledWith(editableView.order!.id, 'before');
  data.set('text/x-elspeth-scope', 'another-page');
  fireEvent.drop(wrapper, { dataTransfer: transfer });
  expect(drop).toHaveBeenCalledOnce();
  data.set('text/x-elspeth-scope', actions.order.scope);
  for (const id of ['']) {
    data.set('text/x-elspeth-id', id);
    fireEvent.drop(wrapper, { dataTransfer: transfer });
  }
  expect(drop).toHaveBeenCalledOnce();
  fireEvent.dragLeave(wrapper);
  fireEvent.dragEnd(wrapper);
  data.set('text/x-elspeth-id', 'other');
  for (const type of ['dragover', 'drop']) {
    const event = Object.assign(new Event(type, { bubbles: true }), {
      clientY: 42,
      dataTransfer: transfer,
    });
    fireEvent(wrapper, event);
  }
  expect(drop).toHaveBeenLastCalledWith('other', 'after');
  data.delete('text/x-elspeth-id');
  fireEvent.drop(wrapper, { dataTransfer: transfer });
  view.rerender(
    <Editable
      inCollection
      actions={{ ...actions, disabled: true }}
      label="role"
    >
      Role content
    </Editable>,
  );
  expect(screen.getByRole('button', { name: 'Edit role' })).toBeDisabled();
  expect(grip).toHaveAttribute('draggable', 'false');
  data.clear();
  fireEvent.dragStart(grip, { dataTransfer: transfer });
  expect(data.size).toBe(0);
  fireEvent.dragOver(wrapper);
  fireEvent.drop(wrapper, { dataTransfer: transfer });
  view.rerender(
    <Editable
      inCollection
      actions={{ ...actions, order: null, remove: null, feature: null }}
      label="role"
    >
      Role content
    </Editable>,
  );
  fireEvent.dragStart(wrapper, { dataTransfer: transfer });
  fireEvent.dragOver(wrapper);
  fireEvent.drop(wrapper, { dataTransfer: transfer });
  expect(
    screen.queryByRole('button', { name: 'Delete role' }),
  ).not.toBeInTheDocument();
  view.rerender(
    <Editable
      inCollection
      actions={{
        ...actions,
        order: { ...actions.order, up: null, down: null },
      }}
      label="role"
    >
      Role content
    </Editable>,
  );
  expect(screen.getByRole('button', { name: 'Move role up' })).toBeDisabled();
  view.rerender(
    <Editable inCollection actions={null} label="role">
      Public role
    </Editable>,
  );
  expect(view.container).toHaveTextContent('Public role');
  expect(screen.queryByRole('group')).not.toBeInTheDocument();
  editableView.edit();
  editableView.remove!();
  editableView.order!.up!();
  editableView.order!.down!();
  editableView.order!.drop('00000000-0000-4000-8000-000000000001', 'before');
  editableView.feature!.apply();
});

const row = (disabled: boolean, end = false) => (
  <Editable
    inCollection
    actions={{
      ...editableView,
      disabled,
      order: {
        ...editableView.order!,
        down: end ? null : editableView.order!.down,
      },
    }}
    label="role"
  >
    Role
  </Editable>
);

it('restores the move button after saving without taking focus from another control', () => {
  const view = render(row(false));
  const up = screen.getByRole('button', { name: 'Move role up' });
  const down = screen.getByRole('button', { name: 'Move role down' });
  fireEvent.click(up);
  view.rerender(row(true));
  view.rerender(row(false));
  expect(up).toHaveFocus();
  down.focus();
  fireEvent.click(down);
  view.rerender(row(true));
  view.rerender(row(false, true));
  expect(up).toHaveFocus();
  fireEvent.click(up);
  view.rerender(row(true));
  const other = document.body.appendChild(document.createElement('button'));
  other.focus();
  view.rerender(row(false));
  expect(other).toHaveFocus();
  other.remove();
});

it('returns focus to the same record when its banner disappears, even with duplicate titles', async () => {
  let finish!: () => void;
  const saving = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const banner = {
    ...editableView,
    feature: { label: 'Remove feature', apply: () => saving },
  };
  const cards = (featured: boolean) => (
    <>
      {featured && (
        <Editable label="Stream" actions={banner}>
          Banner
        </Editable>
      )}
      <Editable
        inCollection
        label="Stream"
        actions={{
          ...editableView,
          order: { ...editableView.order!, id: 'different' },
        }}
      >
        Other
      </Editable>
      <Editable inCollection label="Stream" actions={editableView}>
        Original
      </Editable>
    </>
  );
  const view = render(cards(true));
  fireEvent.click(screen.getByRole('button', { name: 'Remove feature' }));
  view.rerender(cards(false));
  expect(document.body).toHaveFocus();
  finish();
  await saving;
  expect(screen.getAllByRole('button', { name: 'Feature' })[1]).toHaveFocus();
});

it('restores a surviving feature button unless the editor moved focus during the save', async () => {
  render(row(false));
  const feature = screen.getByRole('button', { name: 'Feature' });
  const edit = screen.getByRole('button', { name: 'Edit role' });
  fireEvent.click(feature);
  feature.blur();
  await Promise.resolve();
  expect(feature).toHaveFocus();
  fireEvent.click(feature);
  edit.focus();
  await Promise.resolve();
  expect(edit).toHaveFocus();
});

it('ignores matching drops outside a collection even when the record can be reordered', () => {
  const drop = vi.fn();
  const order = { ...editableView.order!, drop };
  const { container } = render(
    <Editable label="role" actions={{ ...editableView, order }}>
      Selected role
    </Editable>,
  );
  expect(screen.queryByTitle('Drag to reorder')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /Move role/ }),
  ).not.toBeInTheDocument();
  const target = container.firstElementChild!;
  expect(fireEvent.dragOver(target)).toBe(true);
  fireEvent.drop(target, {
    dataTransfer: {
      getData: (key: string) =>
        key.endsWith('scope') ? order.scope : 'another-role',
    },
  });
  expect(drop).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Feature' })).toBeEnabled();
});
