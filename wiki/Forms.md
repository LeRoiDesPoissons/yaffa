

## Async Validators, `FormArray`, `submitted`, & Schema Adapters

```ts
import { Form, FormField, FormArray, zodValidator, valibotValidator } from '@leroidespoissons/yaffa/forms';

// Async validator (receives { http, signal } automatically)
const username = new FormField('', [], [
  async (val, { http, signal }) => {
    const res = await http.get<{ available: boolean }>(`/api/users/check?name=${encodeURIComponent(val)}`, { signal });
    return res.available ? null : { taken: true };
  }
]);
await username.validateAsync();

// Dynamic FormArray
const tags = new FormArray([new FormField('yaffa')]);
tags.push(new FormField('v2'));
tags.removeAt(0);

// Submitted state
const form = new Form({ username });
form.markAsSubmitted();
console.log(form.submitted); // true

// Zod / Valibot adapters
const email = new FormField('', [zodValidator(emailSchema)]);
```
