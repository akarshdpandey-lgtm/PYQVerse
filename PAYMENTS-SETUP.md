# PYQVerse Payments — UPI QR + UTR (dormant backend)

**Current strategy:** sab free hai. Pricing page par koi paid plan nahi
dikhta — sirf "Everything is free". Backend me ek hi paid plan (Pro)
ready hai lekin dormant hai; wo tab on hoga jab founder bolega. Tab tak
har logged-in user ko full unlimited access milta hai (unlimited tests,
full papers, all notes/flashcards).

Admin page (`#/admin`, sirf admin account ko dikhta hai) par total
registered users ka count milta hai.

## Paid plan ON karna ho to (jab founder bole)

Render dashboard → pyqverse service → **Environment** → ye vars daalo:

| Variable | Value | Matlab |
|---|---|---|
| `PAYMENTS_ENABLED` | `1` | Backend payment flow + paywall ON (default off = sab free) |
| `UPI_ID` | tumhari UPI ID, e.g. `yourname@okhdfcbank` | QR isi par paisa bhejega |
| `UPI_NAME` | `PYQVerse` (optional) | UPI app me dikhne wala naam |
| `ADMIN_EMAIL` | tumhara login email | Isi account ko `#/admin` approval page milega |

Note: abhi UI me paid plan ka koi button/page nahi hai — ON karne se pehle
pricing page par Pay via UPI wala hissa wapas jodna hoga (backend order/UTR
API ready hai). Uske baad flow:

1. User plan chunta hai → server amount fix karke QR banata hai
   (order reference ke saath) → user kisi bhi UPI app se scan karke pay karta hai.
2. User payment ke baad **UTR / reference number** submit karta hai.
   Order `pending` ho jata hai; duplicate UTR reject hota hai.
3. Tum `#/admin` kholo, UTR apne UPI/bank statement se match karo,
   **Approve** dabao → user ka plan 30 din ke liye activate.
   Galat/fake UTR par **Reject** — user ko status dikh jata hai.
4. Renew karne par 30 din current expiry se aage badhte hain.

## Safety notes

- Amount hamesha server-side plan se aata hai — user amount badal nahi sakta.
- Ek user ka ek hi payment ek time par pending reh sakta hai; order/UTR
  submit par rate limit hai.
- Personal UPI par commercial payment ki bank daily limit hoti hai.
  Users badhne par Razorpay proper gateway lagana behtar rahega
  (chhote amount par 2% fee bhi chhoti hogi) — tab ye manual flow band kar dena.
- `PAYMENTS_ENABLED` wapas `0` karne se sab phir free ho jata hai
  (paid users ka plan record rehta hai).
