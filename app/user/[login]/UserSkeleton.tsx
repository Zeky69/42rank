export default function UserSkeleton() {
  return (
    <section className="tile who" aria-busy="true">
      <div className="who-photo skel" />
      <div className="who-info">
        <span className="skel" style={{ width: "min(420px, 80%)", height: 52 }} />
        <span className="skel" style={{ width: "min(260px, 55%)", height: 18 }} />
        <span className="skel" style={{ width: "100%", height: 12, marginTop: "auto" }} />
      </div>
    </section>
  );
}
