defmodule Journal.Page do
  use Phoenix.Component

  def post(assigns) do
    ~H"""
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <title>{@post.title}</title>
        <link rel="stylesheet" href="/assets/app.css" />
      </head>
      <body>
        <h1>{@post.title}</h1>
        {Phoenix.HTML.raw(@post.body)}
      </body>
    </html>
    """
  end
end
