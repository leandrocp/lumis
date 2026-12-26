import createMDX from "@next/mdx";

const withMDX = createMDX({
  options: {
    rehypePlugins: [
      [
        "@lumis-sh/rehype-lumis",
        {
          themes: { light: "github_light", dark: "github_dark" },
          defaultTheme: "light-dark()",
        },
      ],
    ],
  },
});

export default withMDX({
  pageExtensions: ["js", "jsx", "md", "mdx", "ts", "tsx"],
});
