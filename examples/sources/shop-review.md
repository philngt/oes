# Shop reporting review · synthetic notes, revision 1
Finance will reconcile the month-end payout and decide whether it can publish a refund breakdown by product.
The Finance team owns the reconciliation. Keep one result for each paid order, identified within its tenant.
For every order, subtract the sum of settled refunds from the sum of payments through month end, in one currency. Keep orders without refunds in scope.
A refund requested in March but settled in April belongs in April. Never include a pending refund in March.
For the product report, start from each paid order line, look up the SKU and sum the settled refund amount attributable to that line. Group these amounts by SKU through month end.
Two products on the same order do not justify charging the entire refund to both products.
The refund feed identifies the order only. Finance has not approved a rule for assigning an order refund to a line.
