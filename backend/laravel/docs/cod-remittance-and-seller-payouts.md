# COD remittance and seller payout operations

## Money and state boundaries

- Delivery status, buyer payment status, COD collection/remittance status, and seller payout status are separate records and transitions.
- Rider collection and remittance submissions are reports, not receipt confirmation. Submitted evidence never marks an order paid.
- An administrator reconciles a COD batch only after checking the actual cash handover or incoming transaction. A matched batch can mark an individual order paid only when that collection matches its order total.
- The seller payout amount uses the saved per-order merchandise subtotal minus that order's saved `seller_fee`. Delivery fees are excluded; discounts are not deducted again; this workflow does not support discretionary credits or adjustments.
- A newly created payout remains pending. Farmgate has no outbound bank transfer operation. An administrator other than the administrator who created the payout must attest to and record an already-completed external transfer after independently checking it; that record is not proof that Farmgate initiated or independently settled the transfer.
- Histories and API audit events are retained. External transaction references, receiving-account values, and payout destination values are encrypted at rest. Private evidence is served only to authorized actors with no-store headers.

## COD receiving configuration

An authorized admin configures a Farmgate bank account or uploads an online-banking receive-money QR in Admin → Payments. QR images are for inbound funds only; riders enter the exact remittance amount in their banking app. A second admin verifies each destination before it becomes available to riders. Riders provide an external transaction reference and proof; an uploaded receipt remains evidence only until an admin confirms actual receipt. QR receiving does not initiate outgoing transfers.

## Operational rollout

1. Back up the database and verify the backend's existing `APP_KEY` remains available; encrypted fields cannot be read after an unplanned key change.
2. Deploy the application code and run the pending Laravel migrations against the intended database using the normal release procedure. The migration hashes existing encrypted electronic references with the current `APP_KEY` and adds a unique index; verify the existing key is valid before running it. Do not run it against an unverified database.
3. Configure Farmgate's inbound bank details or upload the online-banking receive-money QR in Admin → Payments. A different authorized admin must verify the receiving destination before riders can use it. Reconcile transfer evidence manually; QR setup does not initiate transfers.
4. Review the already stored payout policy and its audit history in Admin Payments. Preserve the existing version and effective date of 2026-11-10; do not upload a separate document or create a replacement policy as part of this rollout.
5. Seller payouts remain disabled for automatic transfers. Manual payout recording should only be enabled when existing policy prerequisites are satisfied; record external completion only after a separate check outside Farmgate and confirmation by an admin other than the payout creator.
6. Exercise all flows with the test suite or sandbox/mocks. Do not send customer emails or initiate real transfers for validation.
