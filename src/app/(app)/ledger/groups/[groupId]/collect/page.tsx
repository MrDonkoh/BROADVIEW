import { GroupCollectionSheet } from "./GroupCollectionSheet";

export default async function GroupCollectPage({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  return (
    <div style={{ padding: "1.5rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
      <h1 style={{ fontSize: "1.3rem", fontWeight: 700 }}>Group collection sheet</h1>
      <GroupCollectionSheet groupId={groupId} />
    </div>
  );
}
