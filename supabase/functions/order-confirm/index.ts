// Retire the obsolete mutating response endpoint. This handler never accesses
// the database, parses a credential, or performs a write. Deploy separately
// only after approval and confirming there are no live legacy proposals.
Deno.serve(() => new Response(JSON.stringify({
  success: false,
  error: "This proposal is no longer available. Please check your latest RTK message or contact us.",
}), {
  status: 410,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
  },
}));
