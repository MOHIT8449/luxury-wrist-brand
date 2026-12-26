// The first Rajnigandha thermal slip, as it was on quick-slip.html (page removed 26 Dec 2026). The PO slip must keep these lines.
function slipHtml(s){
  const when=LWBDate.dt(s.slip_at||s.order_date);
  const u=s.unit||"CASE";
  const lines=s.lines||[];
  // Mohit (2 Nov 2026): no heading, no driver / vehicle lines, one Receiver sign.
  const head='<div class="row"><span>PO <b>'+esc(s.order_no)+'</b></span><span>'+esc(when)+'</span></div>'+
    '<div class="party">'+esc(s.party)+'</div>'+
    (s.party_mobile?'<div>Mobile: <b>'+esc(s.party_mobile)+'</b></div>':"")+
    (s.party_address?'<div class="addr">'+esc(s.party_address)+'</div>':"")+
    (s.dup&&window.LWBDup?LWBDup.print(s.dup):"")+
    '<div class="dash"></div>';
  const body=width==="3"
    ? '<table><thead><tr><th>SKU</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead><tbody>'+
      lines.map(l=>'<tr><td>'+esc(l.sku)+'</td><td class="r">'+fmt(l.qty)+'</td><td class="r">'+money(l.rate)+'</td><td class="r">'+money(l.amount)+'</td></tr>').join("")+'</tbody></table>'
    : lines.map(l=>'<div class="item"><b>'+esc(l.sku)+'</b><div class="row"><span>'+fmt(l.qty)+' × '+money(l.rate)+'</span><b>'+money(l.amount)+'</b></div></div>').join("");
  return head+body+
    '<div class="tot"><span>TOTAL · '+fmt(s.total_qty)+' '+unitWord(u,s.total_qty)+'</span><span>₹'+money(s.total_amount)+'</span></div>'+
    '<div class="sign"><span>Receiver sign</span></div>'+
    (Number(s.print_count)>0?'<div class="foot">Reprint '+fmt(s.print_count)+'</div>':"");
}
