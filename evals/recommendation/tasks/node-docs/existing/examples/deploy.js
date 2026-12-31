import { deploy } from "@handbook/client";

const release = await deploy({ image: "handbook:42", replicas: 3 });
console.log(`Deployed ${release.id}`);
