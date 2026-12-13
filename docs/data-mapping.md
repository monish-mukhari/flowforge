# Visual data mapping

The Configure section of each action now offers **Data from previous steps** and **Insert data** on supported inputs. Users can search sample fields, click to insert a reference at the saved text selection, or drag a field into an input. References remain editable and show a resolved sample preview. Ordinary text and multiple references can be combined in the same input.

For the email-to-spreadsheet example, test the trigger, select its sample, then open Create Spreadsheet Row. Select a spreadsheet and worksheet as usual. Under Received At, choose Insert data and select `receivedAt`; repeat for sender, subject and other columns. A prior Jona action's `text` output is available after that action has a successful, current test.

## n8n research and adaptation

The relevant n8n implementation separates output inspection, draggable field presentation, reference generation, insertion rules and expression evaluation:

- [Data mapping UI](https://docs.n8n.io/data/data-mapping/data-mapping-ui/) describes dragging output data into parameters to generate references.
- [Draggable.vue](https://github.com/n8n-io/n8n/blob/master/packages/frontend/editor-ui/src/app/components/Draggable.vue) handles drag initiation, its movement threshold, drag lifecycle and preview position.
- [MappingPill.vue](https://github.com/n8n-io/n8n/blob/master/packages/frontend/editor-ui/src/features/ndv/runData/components/MappingPill.vue) presents the dragged field and target acceptance state.
- [mappingUtils.ts](https://github.com/n8n-io/n8n/blob/master/packages/frontend/editor-ui/src/app/utils/mappingUtils.ts) generates paths, distinguishes immediate input from named earlier nodes, escapes keys and merges inserted references with existing values.
- [Item linking](https://docs.n8n.io/data/data-mapping/data-item-linking/item-linking-node-building/) preserves relationships between individual input and output items. This becomes relevant if our execution model adds branching or transformations that produce multiple items.

This implementation uses the interaction pattern with our existing React components, theme tokens and runtime. It does not import n8n components or its expression engine. The scope researched is the mapping subsystem, not every subsystem in n8n's repository.

## Architecture

- `apps/web/lib/data-mapping.ts` flattens supported sample leaves, builds references, inserts at a selection and resolves previews.
- `apps/web/components/DataMapping.tsx` supplies a scoped context, the searchable data browser, and reusable input/textarea with picker, drop feedback and preview. Escape closes the picker. Fields can be selected with keyboard or touch without dragging.
- The builder supplies the trigger sample only when its review matches the current trigger configuration and sample. Prior action outputs use the existing `previousOutputs()` filter, which requires a passed test with a matching configuration signature. Current and future actions are excluded. Changing upstream configuration makes outdated test output unavailable.
- Trigger references use existing root paths, such as `{customer.email}`. Earlier action references use `{steps.0.text}`. The first action's execution index is zero even though its displayed step number is two.
- Saved metadata, autosave, import/export and runtime parsing keep their existing format. No database migration is needed. Picking or dragging data does not execute a step or make a provider request.
- Generic connector text fields and textareas, spreadsheet column fields, custom resource inputs, SMTP, HTTP, Solana and Jona inputs share the component. Account and event selectors retain their normal option-based controls.

## Built-in actions

Search for these actions in the app chooser. They use the local worker and require no connected account. Testing uses the same daily test allowance as other steps.

| Action            | Operations                                                                                     | Output                                                                             |
| ----------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Edit Fields       | Set one named text, number or boolean value                                                    | The named field                                                                    |
| Text              | Trim, uppercase, lowercase, replace all, split, join                                           | `text` or a list                                                                   |
| Date & Time       | Current time, format ISO input, shift by signed days, hours or minutes, calculate elapsed time | UTC date, time, ISO timestamp and Unix seconds, or elapsed seconds, hours and days |
| Math              | Add, subtract, multiply, divide                                                                | `result`                                                                           |
| Crypto            | Generate a random UUID, hash text with SHA-256 or SHA-512                                      | `uuid` or hexadecimal `hash`                                                       |
| Sort              | Ascending or descending by value or record field                                               | Ordered list                                                                       |
| Limit             | Keep the first or last N items                                                                 | Shortened list                                                                     |
| Remove Duplicates | Keep the first occurrence of each value or record field                                        | Unique list                                                                        |
| Filter List       | Equals, contains, greater than, less than                                                      | Matching items                                                                     |
| Summarize         | Sum, average, minimum, maximum, count, unique count                                            | `result` and `count`                                                               |
| Aggregate         | Append two lists or collect a field from each record                                           | Combined list                                                                      |
| Compare Lists     | Intersection, only in first, only in second                                                    | Unique values                                                                      |

For example, select a trigger sample containing an `orders` array with a numeric `price` on each order. Choose **Sort → Descending** and use **Insert data** to select the whole orders list. Click **price** under **Field in each item** and test the action. Add **Limit → Keep first items**, map Sort's **items**, enter 3 and test. Finally, choose **Summarize → Sum**, select Limit's **items** and choose **price**. Map **result** into a message or spreadsheet cell.

List inputs accept a single mapped array, one value per line or a JSON array. Choosing an array replaces the entire list input. List results expose `items` and `count`. Lists are limited to 1,000 items and each tool result must fit in 64,000 serialized characters. Comparing lists uses exact scalar values. Filter List returns an empty list when nothing matches and the workflow continues. These actions process one list per run. They do not create branches or run subsequent steps separately for each item.

The designs draw on n8n’s [list transformations](https://github.com/n8n-io/n8n/tree/master/packages/nodes-base/nodes/Transform), [Edit Fields](https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/nodes/Set/v2/SetV2.node.ts) and [Date & Time](https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/nodes/DateTime/V2/DateTimeV2.node.ts). The table lists the operations implemented in FlowForge.

## Current boundaries

Standard text inputs accept scalar dot paths. Nested strings, numbers, booleans and indexed array leaves are offered; nulls and whole objects are excluded. Whole arrays are available in list inputs. Keys containing spaces or dots cannot be represented by the current runtime grammar and are excluded. Trigger roots `steps` and `last` are reserved by execution and are excluded as trigger sources. Field enumeration is bounded to 1,000 entries per source and 20 nesting levels.

The preview is based on selected test samples, not a guarantee about future events. Missing or outdated sample references show an explicit unavailable message. Existing manually entered references remain editable. Advanced JSON inputs remain available; this work does not add visual JSON construction, transformations, branching, or item linking.

The editor updates numbered references when actions move and blocks changes that would delete a referenced source or move it after its consumer. `{last.text}` follows the most recent output. Jona instructions remain fixed. Map data into the Input data field.

## Verification

Unit coverage checks that generated paths resolve through the actual worker parser, including arrays, empty text, zero and false; insertion preserves surrounding text; previews match execution; unavailable references remain explicit; unsupported and reserved paths are excluded.

The browser review uses mocked API responses and checks nested selection replacement, sample previews, a tested prior action output, spreadsheet column mapping, drag-and-drop, keyboard insertion, both desktop themes and mobile overflow. It does not send mail, modify a spreadsheet or call an AI provider.
