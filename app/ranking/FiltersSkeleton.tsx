type Props = {
  isGlobal?: boolean;
  campusName?: string;
  poolYear?: string;
};

// Même phrase que Filters, avec ce qu'on sait déjà : rien ne saute à l'arrivée
// des listes.
export default function FiltersSkeleton({
  isGlobal,
  campusName,
  poolYear,
}: Props) {
  const place = isGlobal ? "tous les campus" : campusName;
  return (
    <h1 className="sentence" aria-busy="true">
      Le classement <span className="skel skel-word" style={{ width: "4.6em" }} />{" "}
      {isGlobal ? "sur" : "à"}{" "}
      {place ? (
        <span className="word">{place}</span>
      ) : (
        <span className="skel skel-word" style={{ width: "4em" }} />
      )}
      , piscine{" "}
      {poolYear ? (
        <span className="word">{poolYear}</span>
      ) : (
        <span className="skel skel-word" style={{ width: "2.4em" }} />
      )}
    </h1>
  );
}
