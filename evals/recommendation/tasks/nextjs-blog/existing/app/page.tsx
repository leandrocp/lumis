import Link from "next/link";
import { Snippet } from "./snippet";

export default function Home() {
  return (
    <>
      <h1>Field notes</h1>
      <ul>
        <li>
          <Link href="/posts/retrying-requests">Retrying requests</Link>
        </li>
      </ul>
      <h2>Snippet of the week</h2>
      <Snippet />
    </>
  );
}
