export default function StandingSkeleton() {
  return (
    <>
      <div className="tile fig fig-place is-loading">
        <span className="fig-val">…</span>
        <span className="fig-lbl">dans ta promo</span>
      </div>
      <div className="tile profile" aria-hidden="true">
        <div className="profile-bars" />
        <span className="skel" style={{ width: "min(420px, 90%)", height: 14, marginTop: 16 }} />
      </div>
    </>
  );
}
