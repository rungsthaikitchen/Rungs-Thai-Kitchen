# Ask Chef Rung — Phase 0 discovery and design

Status: prototype, draft for David and Chef Rung only. Do not merge or release yet.

## Customer experience

A discreet optional **Ask Chef Rung** entry point on the homepage/menu; regular customers continue through the unchanged menu. The prototype is a standalone route at `/ask-chef-rung-preview.html`, not linked from the existing website. No AI API, personal information, order creation, checkout, or production data access.

Ask optional preferences: dish style, default spice, protein, flavour and maximum price per dish, plus whether the customer has an allergy/intolerance. Return up to three exact matches with actual catalogue descriptions, images and prices. Never silently relax a constraint. Show "From" when a required protein has not been chosen. Taste labels and fixed protein associations are draft and require Chef Rung's review. A protein choice is not a vegetarian, vegan or allergen-free claim.

## Safe recommendation contract

- Use current `RTKMenuCatalogue` for IDs, pricing, modifiers, default spice and existing restrictions, never duplicate these in profiles.
- If spice preference is explicit, only match explicit recorded default spice. Do not assume unspecified dishes are non-spicy or promise particular heat. Phase 1 can consider validated ranges.
- Respect requested primary proteins (not extras); preserve distinct battered and unbattered crispy chicken IDs. Prices include selected protein.
- Allergy/intolerance selection stops recommendations and directs the customer to the kitchen. Do not infer allergen suitability. Phase 1 must verify the authoritative dish, modifier, condiment, extras and may-contain information, including cross-contact guidance, before recommendation cards expose allergen information. Do not present a dish as safe.
- Unknown dishes or missing profiles are excluded. Availability is an injected exclusion set for testing only; connect to the forthcoming Admin availability capability in Phase 1 and fail safely on unavailable/stale data.
- No automatic adds or checkout from Phase 0. Phase 1 uses existing customisation/basket with the chosen dish ID and validated option, not direct order submissions.
- No AI explanations until Phase 2; validated menu data and deterministic eligibility remain authoritative.
- Group meals/budgets, repeat favourites and conversion analytics are later phases; no tracking in the prototype.
- No modifications to index.html, admin.html, scheduler, checkout, database, or backend.

## Chef Rung review checklist

1. Are these flavour tags accurate for your actual recipes (not just generic Thai cuisine)?
2. Which dishes would you recommend to newcomers, and why?
3. Which flavours are dominant versus subtle? Which dishes should never be described as mild?
4. Are any fixed protein associations wrong? Keep vegetables/tofu separate from vegetarian suitability.
5. Would you ask a different preference question, or use different language?
6. Before Phase 1, confirm available-item integration, allergen display rules and paths to customisation.

## Draft flavour profiles (42 menu items)

The menu names, prices and spice defaults stay in the catalogue. A dash indicates a default spice level was not explicitly provided; no heat claim should be made. Flavour tags are proposals, not verified recipe statements.

### Starter

| Dish | Proposed flavour tags | Recorded default spice |
|---|---|---|
| Vegetable Spring Rolls (x4) | crispy, savoury | — |
| Chicken Satay | aromatic, savoury | — |
| Prawn Crackers | crispy, savoury | — |
| Pork Skewer (Moo Ping) | sweet, savoury | — |
| Chicken Spring Rolls (x4) | crispy, savoury | — |
| Deep Fried Tofu | crispy, sweet | — |
| Thai Fish Cakes | tangy, savoury | 1/3 |
| Pork Steamed Dumplings | savoury | — |
| Deep Fried Tiger Prawns (x4) | crispy, sweet | — |
| Thai Pork Sausage | tangy, aromatic | — |
| Thai-style Salt & Pepper Crispy Chicken🌶️ | crispy, savoury | 1/3 |
| Thai Spare Ribs (Sii Khrong Moo Yang) | sweet, savoury | — |

### Soup

| Dish | Proposed flavour tags | Recorded default spice |
|---|---|---|
| Tom Yum Soup 🌶️🌶️ | tangy, aromatic | 2/3 |
| Tom Kha🌶️ | creamy, aromatic | 1/3 |

### Salad

| Dish | Proposed flavour tags | Recorded default spice |
|---|---|---|
| Spicy Beef Salad (Yum Nuea)🌶️🌶️ | fresh, tangy | 2/3 |
| Laab🌶️🌶️ | fresh, tangy, savoury | 2/3 |

### Curry

| Dish | Proposed flavour tags | Recorded default spice |
|---|---|---|
| Chefs Special Rainbow Curry🌶️ | creamy, aromatic | 1/3 |
| Green Curry🌶️🌶️ | creamy, aromatic, fresh | 2/3 |
| Red Curry🌶️ | creamy, savoury | 1/3 |
| Massaman Curry | creamy, aromatic, sweet | 0/3 |
| Paneng Curry🌶️ | creamy, aromatic | 1/3 |

### Stir Fry

| Dish | Proposed flavour tags | Recorded default spice |
|---|---|---|
| Stir Fried Crispy Chicken (Pad Kra Pao Gai Krob)🌶️🌶️ | crispy, savoury, aromatic | 2/3 |
| Stir Fried Chilli & Basil (Pad Kra Pao)🌶️🌶️ | savoury, aromatic | 2/3 |
| Stir Fried Ginger (Pad Khing)🌶️ | aromatic, fresh | 1/3 |
| Stir Fried Cashew Nuts | crispy, savoury | 1/3 |
| Sweet & Sour (Pad Priew Wan) | sweet, tangy, fresh | 0/3 |
| Stir Fried Yellow Curry (Pad Pong Karee) | savoury, creamy | 1/3 |
| Stir Fried Chilli Paste (Pad Nam Prik Pao)🌶️🌶️ | savoury, aromatic | 2/3 |
| Stir Fried Black Pepper Sauce | savoury, aromatic | 1/3 |
| Salt & Pepper Chicken & Chips🌶️ | crispy, savoury | 1/3 |

### Noodles & Rice

| Dish | Proposed flavour tags | Recorded default spice |
|---|---|---|
| Pad Thai | sweet, tangy, savoury | 0/3 |
| Chef Rungs Special Pad Thai🌶️🌶️ | sweet, tangy, savoury | 1/3 |
| Pad Kee Mao🌶️🌶️ | aromatic, savoury | 2/3 |
| Thai Stir Fried Noodles (Pad See Ew) | sweet, savoury | 0/3 |
| Thai Special Fried Rice (Khao Pad) | savoury | 0/3 |

### Side Dishes

| Dish | Proposed flavour tags | Recorded default spice |
|---|---|---|
| Jasmine Rice (Khao Suay) | aromatic | — |
| Egg Fried Rice (Khao Pad Khai) | savoury | — |
| Sticky Rice (Khao Neow) | savoury | — |
| Coconut Rice (Khao Man) | creamy | — |
| Chips | crispy | — |
| Fried egg | crispy, savoury | — |
| Thai Style Salt & Pepper Chips🌶️ | crispy, savoury | 1/3 |

