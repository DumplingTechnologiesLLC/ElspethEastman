import { SessionCheck } from '../../ui/SessionCheck/SessionCheck.presentational';
import * as stylex from '@stylexjs/stylex';
import { useEffect, useId, useRef } from 'react';
import { Field } from '../../ui/Controls/Controls.presentational';
import { Dialog, DialogButton } from '../../ui/Dialog/Dialog.presentational';
import { tokens } from '../../ui/tokens.stylex';
import type { useContentEditorState } from './useContentEditorState';

const css = stylex.create({
  confirmation: { overflowWrap: 'anywhere' },
  fields: { display: 'contents' },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: 20,
    fontFamily: tokens.sans,
  },
  image: {
    display: 'block',
    width: '100%',
    height: 160,
    objectFit: 'cover',
    borderRadius: 4,
  },
  block: { display: 'flex', flexDirection: 'column', gap: 12 },
  controls: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  actions: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'flex-end',
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.line,
    paddingTop: 16,
    marginTop: 8,
  },
  error: { color: tokens.error, fontSize: 13, lineHeight: 1.5 },
  preview: { margin: 0, display: 'flex', flexDirection: 'column', gap: 8 },
  hint: { color: tokens.secondary, fontSize: 12, lineHeight: 1.5 },
  row: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.line,
    padding: 12,
  },
  heading: {
    fontSize: 11,
    fontWeight: 400,
    letterSpacing: '1.2px',
    textTransform: 'uppercase',
    color: tokens.accent,
    margin: 0,
  },
  file: {
    color: tokens.foreground,
    width: '100%',
    fontFamily: tokens.sans,
    marginTop: 8,
  },
});
function LocalPreview({ file }: { file: File }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    ref.current!.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <img ref={ref} {...stylex.props(css.image)} alt="Current image preview" />
  );
}

export function ContentEditor({
  check,
  form,
  saving,
  uploading,
  attributionLocked,
  confirmingDelete,
  errors,
  change,
  cancel,
  addRow,
  changeRow,
  removeRow,
  moveRow,
  selectImage,
  removeImage,
  save,
  confirmDelete,
  remove,
}: ReturnType<typeof useContentEditorState>) {
  const ref = useRef<HTMLFormElement>(null);
  const imageErrorId = useId();
  const summary = useRef<HTMLDivElement>(null);
  const wasConfirming = useRef(false);
  useEffect(() => {
    if (confirmingDelete || wasConfirming.current) {
      const action = confirmingDelete ? 'keep' : 'delete';
      ref.current
        ?.querySelector<HTMLElement>(`[data-action="${action}"]`)
        ?.focus();
    }
    wasConfirming.current = confirmingDelete;
  }, [confirmingDelete]);
  useEffect(() => {
    if (errors.length === 0) return;
    const invalid = ref.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"]:enabled',
    );
    (invalid ?? summary.current)?.focus();
  }, [errors]);
  if (form === null) return null;
  return (
    <Dialog
      title={form.title}
      context="Portfolio editor"
      dismissible={!saving}
      onClose={confirmingDelete ? () => confirmDelete(false) : cancel}
    >
      <form
        ref={ref}
        {...stylex.props(css.form)}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (check.paused) return;
          // Native date controls expose both a partial date and an intentional
          // clear as ''. Only the browser can still tell them apart here.
          for (const date of event.currentTarget.querySelectorAll<HTMLInputElement>(
            'input[type="datetime-local"]',
          )) {
            if (date.validity.badInput) {
              date.reportValidity();
              return;
            }
          }
          void save();
        }}
      >
        <SessionCheck {...check} />
        {errors.length > 0 && (
          <div
            ref={summary}
            tabIndex={-1}
            role="alert"
            {...stylex.props(css.error)}
          >
            {errors.map((message) => (
              <p key={message}>{message}</p>
            ))}
          </div>
        )}
        {confirmingDelete && (
          <section {...stylex.props(css.block)} aria-label="Confirm deletion">
            <p {...stylex.props(css.confirmation)}>
              Delete “{form.deleteLabel}”? This cannot be undone.
            </p>
            <div {...stylex.props(css.controls)}>
              <DialogButton
                variant="secondary"
                disabled={saving}
                data-action="keep"
                onClick={() => confirmDelete(false)}
              >
                Keep item
              </DialogButton>
              <DialogButton
                variant="danger"
                disabled={saving || uploading || check.paused}
                onClick={() => void remove()}
              >
                {saving ? 'Deleting…' : 'Delete permanently'}
              </DialogButton>
            </div>
          </section>
        )}
        {/* Preserve native input state if the editor returns from confirmation. */}
        <fieldset
          hidden={confirmingDelete}
          disabled={confirmingDelete}
          {...stylex.props(!confirmingDelete && css.fields)}
        >
          {form.image !== null && (
            <section {...stylex.props(css.block)} aria-label="Image">
              <figure {...stylex.props(css.preview)}>
                {form.image.file ? (
                  <LocalPreview file={form.image.file} />
                ) : (
                  form.image.url !== null && (
                    <img
                      {...stylex.props(css.image)}
                      src={form.image.url}
                      alt="Current image preview"
                    />
                  )
                )}
                <figcaption {...stylex.props(css.hint)}>
                  {form.image.required
                    ? 'An image and alt text are required.'
                    : 'Optional image. Alt text is required when an image is chosen.'}
                </figcaption>
              </figure>
              {form.image.file && (
                <span {...stylex.props(css.hint)}>
                  Local preview. Publishing uploads this image before saving
                  your changes.
                </span>
              )}
              <label {...stylex.props(css.hint)}>
                Choose image
                <input
                  {...stylex.props(css.file)}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-invalid={form.image.error !== ''}
                  aria-describedby={
                    form.image.error !== '' ? imageErrorId : undefined
                  }
                  disabled={saving || uploading || attributionLocked}
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    if (file !== undefined) selectImage(file);
                    event.currentTarget.value = '';
                  }}
                />
              </label>
              {form.image.error !== '' && (
                <span id={imageErrorId} {...stylex.props(css.error)}>
                  {form.image.error}
                </span>
              )}
              {uploading && <span role="status">Uploading image…</span>}
              {attributionLocked && (
                <p {...stylex.props(css.hint)}>
                  Credit and source were saved with this upload. Remove the
                  image before choosing another or changing its attribution.
                </p>
              )}
              {(form.image.file || form.image.url !== null) && (
                <DialogButton
                  variant="secondary"
                  disabled={saving || uploading}
                  onClick={removeImage}
                >
                  Remove image
                </DialogButton>
              )}
            </section>
          )}
          {form.fields.map((item) => (
            <Field
              key={item.key}
              label={item.label}
              value={item.value}
              kind={item.kind}
              options={item.options}
              required={item.required}
              disabled={saving || item.disabled}
              error={item.error}
              onChange={(next) => change(item.key, next)}
            />
          ))}
          {form.rows !== null && (
            <section {...stylex.props(css.block)} aria-label={form.rows.title}>
              <h3 {...stylex.props(css.heading)}>{form.rows.title}</h3>
              {form.rows.items.map((row, index) => (
                <div key={row.key} {...stylex.props(css.row)}>
                  <Field
                    label={`Row ${index + 1} label`}
                    value={row.label}
                    error={row.labelError}
                    onChange={(next) => changeRow(row.key, 'label', next)}
                    disabled={saving}
                    required
                  />
                  <Field
                    label={`Row ${index + 1} value`}
                    value={row.value}
                    error={row.valueError}
                    onChange={(next) => changeRow(row.key, 'value', next)}
                    disabled={saving}
                    required
                  />
                  <div {...stylex.props(css.controls)}>
                    <DialogButton
                      variant="secondary"
                      disabled={saving || !row.canMoveUp}
                      onClick={() => moveRow(row.key, -1)}
                      aria-label={`Move row ${index + 1} up`}
                    >
                      ↑
                    </DialogButton>
                    <DialogButton
                      variant="secondary"
                      disabled={saving || !row.canMoveDown}
                      onClick={() => moveRow(row.key, 1)}
                      aria-label={`Move row ${index + 1} down`}
                    >
                      ↓
                    </DialogButton>
                    {row.canRemove && (
                      <DialogButton
                        variant="secondary"
                        disabled={saving}
                        onClick={() => removeRow(row.key)}
                      >
                        Remove row {index + 1}
                      </DialogButton>
                    )}
                  </div>
                </div>
              ))}
              <DialogButton
                variant="secondary"
                disabled={saving || !form.rows.canAdd}
                onClick={addRow}
              >
                Add row
              </DialogButton>
            </section>
          )}
          <footer {...stylex.props(css.actions)}>
            {form.canDelete && (
              <DialogButton
                variant="danger"
                disabled={saving || uploading}
                data-action="delete"
                onClick={() => confirmDelete(true)}
              >
                Delete item
              </DialogButton>
            )}
            <DialogButton
              variant="secondary"
              disabled={saving}
              onClick={cancel}
            >
              Cancel
            </DialogButton>
            <DialogButton
              type="submit"
              disabled={saving || uploading || check.paused}
            >
              {saving ? 'Publishing…' : 'Publish changes'}
            </DialogButton>
          </footer>
        </fieldset>
      </form>
    </Dialog>
  );
}
