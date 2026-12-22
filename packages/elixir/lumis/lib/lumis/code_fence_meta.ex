defmodule Lumis.CodeFenceMeta do
  @moduledoc """
  The options a Markdown code fence's meta sets, as `Lumis.parse_code_fence_meta/1`
  reads them.

  Every field is `nil` when the meta does not set it, or sets it to an empty or
  invalid value. Each one matches the formatter option of the same name, so
  `highlight_lines` and `highlight_lines_style` can go straight into
  `highlight_lines: %{lines: lines, style: style}`.
  """

  defstruct theme: nil,
            pre_class: nil,
            highlight_lines: nil,
            highlight_lines_style: nil,
            highlight_lines_class: nil,
            include_highlights: nil,
            unrecognized: []

  @typedoc """
  - `:theme` - `theme=github_dark`: the theme to highlight with.
  - `:pre_class` - `pre_class="a b"`: classes to add to the `<pre>` element.
  - `:highlight_lines` - `highlight_lines="1,3-5"`: 1-based inclusive line ranges, a single line as `1..1`.
  - `:highlight_lines_style` - `highlight_lines_style="background: yellow"`, or `:theme` for `theme`, the theme's own highlight color.
  - `:highlight_lines_class` - `highlight_lines_class=emphasis`: a class for highlighted lines.
  - `:include_highlights` - `include_highlights`, `include_highlights=true` or `include_highlights=false`.
  - `:unrecognized` - every other word in the meta, in order, as `{name, value}`. `value` is the text after the first `=`, or `nil` when the word has none.
  """
  @type t :: %__MODULE__{
          theme: String.t() | nil,
          pre_class: String.t() | nil,
          highlight_lines: [Range.t(pos_integer(), pos_integer())] | nil,
          highlight_lines_style: :theme | String.t() | nil,
          highlight_lines_class: String.t() | nil,
          include_highlights: boolean() | nil,
          unrecognized: [{name :: String.t(), value :: String.t() | nil}]
        }
end
