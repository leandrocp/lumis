defmodule Journal.Blog do
  alias Journal.Post

  use NimblePublisher,
    build: Post,
    from: Path.expand("../../posts/**/*.md", __DIR__),
    as: :posts

  @posts Enum.sort_by(@posts, & &1.date, {:desc, Date})

  def all_posts, do: @posts
end
