// Account pages read private cookies and order IDs at request time. Keep
// the shared shell prerenderable without caching a customer's order data.
const Loading = () => (
  <div role="status" className="min-h-[50vh] py-8 text-foreground-muted">
    Loading your account…
  </div>
);

export { Loading as default };
