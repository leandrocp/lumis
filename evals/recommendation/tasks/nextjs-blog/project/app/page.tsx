import Link from "next/link";

export default function Home() {
  return (
    <>
      <h1>Field notes</h1>
      <ul>
        <li>
          <Link href="/posts/retrying-requests">Retrying requests</Link>
        </li>
      </ul>
    </>
  );
}
