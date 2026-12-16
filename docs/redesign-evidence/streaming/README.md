# Streaming visual evidence

The Streaming desktop (244:923) and mobile (345:5854) Figma frames are the design references. The captures show the current Storybook page in pinned Playwright Chromium on macOS at desktop, tablet (768 px), and mobile widths, plus the mobile CMS. Image decoding, viewport width, and page errors are recorded in checks.json.

The canonical stream image is unmodified Figma artwork with CSS grayscale/color motion. The hero becomes an image followed by content on mobile. “Featured stream” identifies the editor’s selection. The CMS keeps that record in the complete stream list for ordering and editing. Removing the feature from the banner returns keyboard focus to the same record’s Feature button.

Recent streams and clips use separate grids. Each grid switches to one column when the content area is 720 px wide or narrower. Long titles, categories and link labels wrap inside their cards.

Figma sample entries and example.invalid destinations are story fixtures. Production images and actions come from API records. RTL tests the hook and presentation independently, including full CMS membership and non-promotable clips. Runtime coverage remains 100%.
