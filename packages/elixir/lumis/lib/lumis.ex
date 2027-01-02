defmodule Lumis do
  @external_resource "README.md"

  @moduledoc "README.md"
             |> File.read!()
             |> String.split("<!-- MDOC -->")
             |> Enum.fetch!(1)

  require Logger
  alias Lumis.Formatter.HTML
  alias Lumis.Theme

  @built_in_formatters [
    :html_inline,
    :html_linked,
    :html_multi_themes,
    :bbcode_scoped,
    :terminal
  ]

  @typedoc """
  A language name, filename, or path with extension.

  See `Lumis.Languages.available/0` to list all available languages or check out a list of [available languages](https://docs.rs/lumis/latest/lumis/#languages-available).

  ## Examples

      - "elixir"
      - ".ex"
      - "app.ex"
      - "lib/app.ex"

  """
  @type language :: String.t() | nil

  @typedoc """
  Theme used to apply styles on the highlighted source code.

  See `Lumis.Theme.available/0` to list all available themes or check out a list of [available themes](https://docs.rs/lumis/latest/lumis/#themes-available).
  """
  @type theme :: String.t() | Lumis.Theme.t() | nil

  @typedoc """
  Highlight lines options for Inline HTML formatter.
  """
  @type html_inline_highlight_lines ::
          %{
            lines: [pos_integer() | Range.t()],
            style: :theme | String.t() | nil,
            class: String.t() | nil
          }
          | nil

  @typedoc """
  Highlight lines options for Linked HTML formatter.
  """
  @type html_linked_highlight_lines ::
          %{
            lines: [pos_integer() | Range.t()],
            class: String.t()
          }
          | nil

  @typedoc """
  Highlight lines options for the Terminal formatter.
  """
  @type terminal_highlight_lines ::
          %{
            lines: [pos_integer() | Range.t()],
            background: String.t() | nil
          }
          | nil

  @typedoc """
  Highlight lines options for the BBCode formatter.
  """
  @type bbcode_highlight_lines ::
          %{
            lines: [pos_integer() | Range.t()]
          }
          | nil

  @typedoc """
  Wraps the highlighted code with custom open and close HTML tags.
  """
  @type header ::
          %{
            close_tag: String.t(),
            open_tag: String.t()
          }
          | nil

  @typedoc """
  HTML attributes represented as an ordered list of `{name, value}` pairs.

  A name is an atom or a string. A string name suits a name that comes from
  user input, such as a Markdown attribute, which should not become an atom;
  the helpers in `Lumis.Formatter.HTML` return it as a string, except `class`,
  `style`, `translate` and `tabindex`, which they always return as atoms.

  A string value writes `name="value"`. `true` writes the bare `name` HTML gives
  boolean attributes such as `hidden`, and `false` removes an attribute Lumis
  would otherwise generate.
  """
  @type html_attrs :: [{atom() | String.t(), String.t() | boolean()}]

  @html_attrs_error "HTML attributes must be a list of {name, value} pairs, named by an atom or a string, with string or boolean values"

  @typedoc """
  What an HTML formatter writes around the highlighted tokens.

  `:block` is a `<pre><code>` block holding one `<span class="l-line">` per line.
  `:inline` is the token spans and the text between them, and nothing else, for
  a `<code>` or other element the page already owns. Lines are separated by
  `\\n` and the last one has no terminator, as in a block. `:pre_class`,
  `:pre_attrs`, `:code_attrs`, `:highlight_lines`, `:line_numbers` and `:header`
  have no effect. The theme's text and background color are not written either,
  because a block writes them on its `<pre>`; put
  `Lumis.Formatter.HTML.pre_attrs/1` on your own element to keep them.
  """
  @type html_structure :: :block | :inline

  @typedoc """
  Options for HTML Multi-Themes formatter.

  The themes are specified as a keyword list where keys are CSS identifiers (atoms)
  and values are theme names (strings) or Theme structs.
  """
  @type html_multi_themes_options ::
          %{
            structure: html_structure(),
            themes: keyword(theme()),
            default_theme: String.t() | nil,
            css_variable_prefix: String.t() | nil,
            pre_class: String.t() | nil,
            pre_attrs: html_attrs(),
            code_attrs: html_attrs(),
            italic: boolean(),
            include_highlights: boolean(),
            highlight_lines: html_inline_highlight_lines() | nil,
            line_numbers: boolean(),
            header: header()
          }
          | nil

  @typedoc """
  Highlighter formatter and its options.

  Available formatters: `:html_inline`, `:html_linked`, `:html_multi_themes`, `:terminal`, `:bbcode_scoped`

  * `:html_inline` - generates `<span>` tags with inline styles for each token, for example: `<span style="color: #6eb4bff;">Atom</span>`.
  * `:html_linked` - generates `<span>` tags with `class` representing the token type, for example: `<span class="l-keyword-special">Atom</span>`.
     Must link an external CSS in order to render colors, see more at [HTML Linked](https://hexdocs.pm/lumis/Lumis.html#module-html-linked).
  * `:html_multi_themes` - generates HTML with CSS custom properties (variables) for multiple themes, enabling light/dark mode support.
     Inspired by [Shiki Dual Themes](https://shiki.style/guide/dual-themes).
  * `:terminal` - generates ANSI escape codes for terminal output.
  * `:bbcode_scoped` - generates nested BBCode tags using highlight scope names, for example: `[keyword-elixir]defmodule[/keyword-elixir]`.

  You can either pass the formatter as an atom to use default options or a tuple with the formatter name and options, so both are equivalent:

      # passing only the formatter name like below:
      :html_inline
      # is the same as passing an empty list of options:
      {:html_inline, []}

  A custom formatter can be any module implementing `Lumis.Formatter`, passed
  either directly or with options:

      {MyFormatter, language: "elixir"}

  ## Available Options:

  * `html_inline`:

      - `:language` (`t:language/0` - default: `nil`) - the language used by the formatter. When omitted, Lumis tries to auto-detect it from the source.
      - `:structure` (`t:html_structure/0` - default: `:block`) - `:block` writes a `<pre><code>` block; `:inline` writes only the token spans, for markup the page already owns, and ignores the options that configure a block.
      - `:theme` (`t:theme/0` - default: `nil`) - the theme to apply styles on the highlighted source code.
      - `:pre_class` (`t:String.t/0` - default: `nil`) - the CSS class to append into the wrapping `<pre>` tag.
      - `:pre_attrs` (`t:html_attrs/0` - default: `[]`) - attributes merged into the wrapping `<pre>` tag.
      - `:code_attrs` (`t:html_attrs/0` - default: `[]`) - attributes merged into the nested `<code>` tag.
      - `:include_highlights` (`t:boolean/0` - default: `false`) - include the highlight scope name in a `data-highlight` attribute. Useful for debugging.
      - `:highlight_lines` (`t:html_inline_highlight_lines/0` - default: `nil`) - highlight specific lines either using the theme `highlighted` style or with custom CSS styling.
      - `:line_numbers` (`t:boolean/0` - default: `false`) - open each line with a `<span class="l-line-number">` gutter carrying its number.
      - `:header` (`t:header/0` - default: `nil`) - wrap the highlighted code with custom open and close HTML tags.

  * `html_linked`:

      - `:language` (`t:language/0` - default: `nil`) - the language used by the formatter. When omitted, Lumis tries to auto-detect it from the source.
      - `:structure` (`t:html_structure/0` - default: `:block`) - `:block` writes a `<pre><code>` block; `:inline` writes only the token spans, for markup the page already owns, and ignores the options that configure a block.
      - `:pre_class` (`t:String.t/0` - default: `nil`) - the CSS class to append into the wrapping `<pre>` tag.
      - `:pre_attrs` (`t:html_attrs/0` - default: `[]`) - attributes merged into the wrapping `<pre>` tag.
      - `:code_attrs` (`t:html_attrs/0` - default: `[]`) - attributes merged into the nested `<code>` tag.
      - `:highlight_lines` (`t:html_linked_highlight_lines/0` - default: `nil`) - highlight specific lines either using the `l-highlighted` class from themes or with a custom CSS class.
      - `:line_numbers` (`t:boolean/0` - default: `false`) - open each line with a `<span class="l-line-number">` gutter carrying its number.
      - `:header` (`t:header/0` - default: `nil`) - wrap the highlighted code with custom open and close HTML tags.

  * `html_multi_themes`:

      - `:language` (`t:language/0` - default: `nil`) - the language used by the formatter. When omitted, Lumis tries to auto-detect it from the source.
      - `:structure` (`t:html_structure/0` - default: `:block`) - `:block` writes a `<pre><code>` block; `:inline` writes only the token spans, for markup the page already owns, and ignores the options that configure a block.
      - `:themes` (`keyword(theme())` - required) - keyword list of theme identifiers to theme names/structs. Theme identifiers become CSS class names and CSS variable prefixes. Example: `[light: "github_light", dark: "github_dark"]`.
      - `:default_theme` (`t:String.t/0` - default: `nil`) - controls inline color rendering: specify a theme identifier for inline colors, use `"light-dark()"` for CSS light-dark() function, or `nil` for CSS variables only.
      - `:css_variable_prefix` (`t:String.t/0` - default: `nil`) - CSS variable prefix (defaults to `"--lumis"` if nil). Generates variables like `--lumis-light` (color), `--lumis-light-bg` (background), `--lumis-light-font-style`, etc.
      - `:pre_class` (`t:String.t/0` - default: `nil`) - the CSS class to append into the wrapping `<pre>` tag.
      - `:pre_attrs` (`t:html_attrs/0` - default: `[]`) - attributes merged into the wrapping `<pre>` tag.
      - `:code_attrs` (`t:html_attrs/0` - default: `[]`) - attributes merged into the nested `<code>` tag.
      - `:include_highlights` (`t:boolean/0` - default: `false`) - include the highlight scope name in a `data-highlight` attribute.
      - `:highlight_lines` (`t:html_inline_highlight_lines/0` - default: `nil`) - highlight specific lines (same as html_inline).
      - `:line_numbers` (`t:boolean/0` - default: `false`) - open each line with a `<span class="l-line-number">` gutter carrying its number.
      - `:header` (`t:header/0` - default: `nil`) - wrap the highlighted code with custom open and close HTML tags.

  * `terminal`:

      - `:language` (`t:language/0` - default: `nil`) - the language used by the formatter. When omitted, Lumis tries to auto-detect it from the source.
      - `:theme` (`t:theme/0` - default: `nil`) - the theme to apply styles on the highlighted source code.
      - `:background` (`:theme | t:String.t/0 | nil` - default: `nil`) - fallback background behavior: `nil` inherits the output background, `:theme` uses the theme's normal background color, and a string uses that color.
      - `:width` (`pos_integer() | nil` - default: `nil`) - pad each rendered terminal line to the given width. This is most useful with `:background`.
      - `:highlight_lines` (`t:terminal_highlight_lines/0` - default: `nil`) - paint specific lines with a background colour, either `:background` or the theme's `highlighted` background.
      - `:line_numbers` (`t:boolean/0` - default: `false`) - prefix each line with its number, right-aligned to the widest one and dimmed with the theme's `comment` colour.

  * `bbcode_scoped`:

      - `:language` (`t:language/0` - default: `nil`) - available when passed as `{:bbcode_scoped, ...}`.
      - `:highlight_lines` (`t:bbcode_highlight_lines/0` - default: `nil`) - wrap specific lines in `[highlighted]...[/highlighted]`.

  ## Examples

  ### Inline HTML formatter with default options

      :html_inline

  There is no default theme, so this emits `<span>` tags without any `style` attribute.
  Pass `:theme` to get colors, or use `:html_linked` to style the output with a CSS file.

  ### Inline HTML formatter with custom options

      {:html_inline, theme: "onedark", pre_class: "example-01", include_highlights: true}

  ### HTML Inline: highlight specific lines

      # apply theme's `highlighted` style
      {:html_inline, theme: "onedark", highlight_lines: %{lines: [2..4, 6], style: :theme}}

      # style: :theme is the default
      {:html_inline, theme: "onedark", highlight_lines: %{lines: [1, 2, 3]}}

      # explicitly use theme style
      {:html_inline, theme: "onedark", highlight_lines: %{lines: [1, 2, 3], style: :theme}}

      # overrides default style
      {:html_inline, theme: "onedark", highlight_lines: %{lines: [1, 3..5, 8], style: "background-color: #fff3cd; border-left: 3px solid #ffc107;"}}

      # with only class and no style
      {:html_inline, theme: "onedark", highlight_lines: %{lines: [1, 2, 3], style: nil, class: "transition-colors duration-500 w-full inline-block bg-yellow-500"}}

  ### HTML Linked: highlight specific lines

      # use default `l-highlighted` class (already present in themes)
      {:html_linked, highlight_lines: %{lines: [2..4, 6]}}

      # use custom class
      {:html_linked, highlight_lines: %{lines: [1, 2, 3], class: "error-line"}}

  ### Inline structure: highlight code inside a sentence

      # only the token spans, to put inside a `<code>` the page already has
      {:html_inline, theme: "onedark", structure: :inline}

  ### Wrap with custom open and close HTML tags

      header = %{
        open_tag: "<div class=\"code-header\"><span>file: app.ex</span>",
        close_tag: "</div>"
      }
      {:html_inline, theme: "onedark", header: header}

  ### HTML Multi-Themes: Light/Dark mode support

      # Basic dual theme with CSS variables
      {:html_multi_themes, themes: [light: "github_light", dark: "github_dark"]}

      # With light-dark() function for automatic theme switching based on system preference
      {:html_multi_themes,
       themes: [light: "github_light", dark: "github_dark"],
       default_theme: "light-dark()"}

      # With inline colors for default theme and CSS variables for others
      {:html_multi_themes,
       themes: [light: "github_light", dark: "github_dark"],
       default_theme: "light"}

      # Multiple themes with custom prefix
      {:html_multi_themes,
       themes: [light: "github_light", dark: "github_dark", dim: "catppuccin_frappe"],
       css_variable_prefix: "--code"}

      # With Theme structs instead of strings
      light_theme = Lumis.Theme.get("github_light")
      dark_theme = Lumis.Theme.get("github_dark")
      {:html_multi_themes, themes: [light: light_theme, dark: dark_theme]}

  ### Terminal formatter

      :terminal

      {:terminal, theme: "github_light"}

      {:terminal, theme: "dracula", background: :theme, width: 120}

      {:terminal, theme: "dracula", background: "#282a36", width: 120}

  ### BBCode Scoped formatter

      :bbcode_scoped

  Emits highlight scope names as tags, not standard forum-style BBCode like `[b]`, `[color]`, or `[code]`.

  See https://docs.rs/lumis/latest/lumis/enum.FormatterOption.html for more info.
  """
  @type formatter ::
          :html_inline
          | {:html_inline,
             [
               language: language(),
               structure: html_structure(),
               theme: theme(),
               pre_class: String.t(),
               pre_attrs: html_attrs(),
               code_attrs: html_attrs(),
               italic: boolean(),
               include_highlights: boolean(),
               highlight_lines: html_inline_highlight_lines(),
               line_numbers: boolean(),
               header: header()
             ]}
          | :html_linked
          | {:html_linked,
             [
               language: language(),
               structure: html_structure(),
               pre_class: String.t(),
               pre_attrs: html_attrs(),
               code_attrs: html_attrs(),
               highlight_lines: html_linked_highlight_lines(),
               line_numbers: boolean(),
               header: header()
             ]}
          | :html_multi_themes
          | {:html_multi_themes,
             [
               language: language(),
               structure: html_structure(),
               themes: keyword(theme()),
               default_theme: String.t(),
               css_variable_prefix: String.t(),
               pre_class: String.t(),
               pre_attrs: html_attrs(),
               code_attrs: html_attrs(),
               italic: boolean(),
               include_highlights: boolean(),
               highlight_lines: html_inline_highlight_lines(),
               line_numbers: boolean(),
               header: header()
             ]}
          | :terminal
          | {:terminal,
             [
               language: language(),
               theme: theme(),
               background: :theme | String.t() | nil,
               width: pos_integer() | nil,
               highlight_lines: terminal_highlight_lines(),
               line_numbers: boolean()
             ]}
          | :bbcode_scoped
          | {:bbcode_scoped, [language: language(), highlight_lines: bbcode_highlight_lines()]}
          | module()
          | {module(), keyword()}

  @highlight_options [
    annotations: [
      type: {:custom, Lumis, :annotations_type, []},
      type_spec: quote(do: [keyword()]),
      type_doc: "`t:keyword/0`",
      default: [],
      doc: """
      Caller-provided semantic ranges for this highlighting operation. Each is a
      keyword list with either an `:offset` or a `:position` range and optional
      `:data`:

          annotations: [
            [offset: {12, 23}, data: %{change: :added}],
            [position: {{1, 10}, {1, 21}}, data: %{change: :removed}]
          ]

      A formatter receives each opening event as
      `{:annotation_start, %{range: {start, end}, data: data}}`, with the range
      resolved to byte offsets. An empty range is a point.
      """
    ],
    rainbow_brackets: [
      type: :boolean,
      default: false,
      doc: "Render nested brackets with rainbow bracket decorations."
    ],
    word_diff: [
      type: :boolean,
      default: false,
      doc: """
      In a document highlighted as `diff`, mark the words that changed between
      removed lines and the added lines that replace them. Other languages ignore
      it.
      """
    ],
    lines: [
      type: {:or, [{:list, {:custom, Lumis, :highlight_lines_type, []}}, nil]},
      type_spec: quote(do: [pos_integer() | Range.t()] | nil),
      type_doc: "list of `t:pos_integer/0` or `t:Range.t/0`, or `nil`",
      default: nil,
      doc: """
      Highlight only these lines, and leave the rest of the source plain:

          lines: [2, 120..160]

      Line numbers start at 1. Ranges may overlap and come in any order, and
      lines the source does not have are ignored. The output still holds the
      whole source, and these lines come out as they do without this option.
      `nil` highlights every line, and an empty list highlights none.

      The whole source is still parsed, so a line inside a multi-line string is
      highlighted as a string. A language injected outside these lines is not
      loaded or parsed. Rainbow brackets and changed words are marked in these
      lines only. Annotations are placed wherever they are.

      To mark lines instead, use the formatter's `:highlight_lines`.
      """
    ],
    budget: [
      type: :keyword_list,
      default: [],
      keys: [
        time_limit: [
          type: {:or, [{:in, 0..18_446_744_073_709_551_615}, nil]},
          default: nil,
          doc: """
          How long one render may take, in milliseconds, `0` for no bound, or
          `nil` for the default of 5000.

          A render that runs out returns the whole file as plain text rather
          than an error, and HTML formatters mark it `data-lumis-budget="time"`.
          Loading a language is not counted against it.
          """
        ],
        match_limit: [
          type: {:or, [{:in, 1..65_536}, nil]},
          default: nil,
          doc: """
          Bound on the query matches Tree-sitter keeps in progress at once, for
          the highlight and bracket queries alike, or `nil` for the default.

          Tree-sitter walks its whole pool of in-progress matches before it
          emits each capture, so the bound is what keeps highlighting linear on
          documents whose markup nests deeply enough to keep many matches open
          at once. Raising it recovers matches that would otherwise be dropped
          on such documents, at that cost.
          """
        ]
      ],
      doc: """
      The work one render is allowed to do:

          budget: [time_limit: 1_000, match_limit: 16_384]

      Both dimensions bound the same render, so they are one option. `nil`
      selects the default for either key.
      """
    ]
  ]

  @formatter_schema [
    type: {:custom, Lumis, :formatter_type, []},
    type_spec: quote(do: Lumis.formatter()),
    type_doc: "`t:Lumis.formatter/0`",
    default: {:html_inline, []},
    doc: "Formatter to apply on the highlighted source code. See the type doc for more info."
  ]

  @html_structure_schema [type: {:in, [:block, :inline]}, default: :block]

  @html_attrs_schema [
    type: {:custom, Lumis, :html_attrs_type, []},
    type_spec: quote(do: Lumis.html_attrs()),
    type_doc: "`t:Lumis.html_attrs/0`",
    default: []
  ]

  @options_schema [
                    language: [
                      type: {:or, [:string, nil]},
                      type_spec: quote(do: Lumis.language()),
                      type_doc: "`t:Lumis.language/0`",
                      deprecated:
                        "Use the :language option inside the formatter tuple instead, eg: {:html_inline, language: \"elixir\"}"
                    ],
                    formatter: @formatter_schema,
                    theme: [
                      type: {:or, [{:struct, Lumis.Theme}, :string, nil]},
                      deprecated: "Use :formatter instead."
                    ],
                    inline_style: [
                      type: :boolean,
                      deprecated: "Use :formatter instead."
                    ],
                    pre_class: [
                      type: {:or, [:string, nil]},
                      deprecated: "Use :formatter instead."
                    ]
                  ] ++ @highlight_options

  @doc false
  def formatter_schema, do: @formatter_schema

  @doc false
  def options_schema, do: @options_schema

  @doc false
  def formatter_type(formatter)
      when formatter in @built_in_formatters do
    formatter_type({formatter, []})
  end

  def formatter_type({:html_inline, options}) when is_list(options) do
    schema = [
      language: [type: {:or, [:string, nil]}, default: nil],
      structure: @html_structure_schema,
      theme: [type: {:or, [{:struct, Lumis.Theme}, :string, nil]}, default: nil],
      pre_class: [type: {:or, [:string, nil]}, default: nil],
      pre_attrs: @html_attrs_schema,
      code_attrs: @html_attrs_schema,
      italic: [
        type: :boolean,
        deprecated: "Customize theme styles with Lumis.Theme.map_styles/2 instead."
      ],
      include_highlights: [type: :boolean, default: false],
      highlight_lines: [
        type:
          {:or,
           [
             nil,
             map: [
               lines: [type: {:list, {:custom, Lumis, :highlight_lines_type, []}}],
               style: [type: {:or, [:string, {:in, [:theme]}, nil]}, default: :theme],
               class: [type: {:or, [:string, nil]}, default: nil]
             ]
           ]},
        default: nil
      ],
      line_numbers: [type: :boolean, default: false],
      header: [
        type:
          {:or,
           [
             nil,
             map: [
               open_tag: [type: :string],
               close_tag: [type: :string]
             ]
           ]},
        default: nil
      ]
    ]

    case NimbleOptions.validate(options, schema) do
      {:ok, validated_opts} ->
        case convert_html_inline_options(validated_opts) do
          {:ok, converted_opts} ->
            {:ok, {:html_inline, converted_opts}}

          {:error, error} ->
            {:error, "invalid options given to html_inline: #{error}"}
        end

      {:error, error} ->
        {:error, "invalid options given to html_inline: #{inspect(error)}"}
    end
  end

  def formatter_type({:html_linked, options}) when is_list(options) do
    schema = [
      language: [type: {:or, [:string, nil]}, default: nil],
      structure: @html_structure_schema,
      pre_class: [type: {:or, [:string, nil]}, default: nil],
      pre_attrs: @html_attrs_schema,
      code_attrs: @html_attrs_schema,
      highlight_lines: [
        type:
          {:or,
           [
             nil,
             map: [
               lines: [type: {:list, {:custom, Lumis, :highlight_lines_type, []}}],
               class: [type: :string, default: "l-highlighted"]
             ]
           ]},
        default: nil
      ],
      line_numbers: [type: :boolean, default: false],
      header: [
        type:
          {:or,
           [
             nil,
             map: [
               open_tag: [type: :string],
               close_tag: [type: :string]
             ]
           ]},
        default: nil
      ]
    ]

    case NimbleOptions.validate(options, schema) do
      {:ok, validated_opts} ->
        case convert_html_linked_options(validated_opts) do
          {:ok, converted_opts} ->
            {:ok, {:html_linked, converted_opts}}

          {:error, error} ->
            {:error, "invalid options given to html_linked: #{error}"}
        end

      {:error, error} ->
        {:error, "invalid options given to html_linked: #{inspect(error)}"}
    end
  end

  def formatter_type({:html_multi_themes, options}) when is_list(options) do
    schema = [
      language: [type: {:or, [:string, nil]}, default: nil],
      structure: @html_structure_schema,
      themes: [
        type: :keyword_list,
        required: true,
        doc:
          "Keyword list of theme identifiers to theme names/structs, e.g., [light: \"github_light\", dark: \"github_dark\"]"
      ],
      default_theme: [
        type: {:or, [:string, nil]},
        default: nil,
        doc:
          "Default theme rendering mode: theme name, \"light-dark()\", or nil for CSS variables only"
      ],
      css_variable_prefix: [
        type: {:or, [:string, nil]},
        default: nil,
        doc: "CSS variable prefix (defaults to \"--lumis\" if nil)"
      ],
      pre_class: [type: {:or, [:string, nil]}, default: nil],
      pre_attrs: @html_attrs_schema,
      code_attrs: @html_attrs_schema,
      italic: [
        type: :boolean,
        deprecated: "Customize theme styles with Lumis.Theme.map_styles/2 instead."
      ],
      include_highlights: [type: :boolean, default: false],
      highlight_lines: [
        type:
          {:or,
           [
             nil,
             map: [
               lines: [type: {:list, {:custom, Lumis, :highlight_lines_type, []}}],
               style: [type: {:or, [:string, {:in, [:theme]}, nil]}, default: :theme],
               class: [type: {:or, [:string, nil]}, default: nil]
             ]
           ]},
        default: nil
      ],
      line_numbers: [type: :boolean, default: false],
      header: [
        type:
          {:or,
           [
             nil,
             map: [
               open_tag: [type: :string],
               close_tag: [type: :string]
             ]
           ]},
        default: nil
      ]
    ]

    case NimbleOptions.validate(options, schema) do
      {:ok, validated_opts} ->
        case convert_html_multi_themes_options(validated_opts) do
          {:ok, converted_opts} ->
            {:ok, {:html_multi_themes, converted_opts}}

          {:error, error} ->
            {:error, "invalid options given to html_multi_themes: #{error}"}
        end

      {:error, error} ->
        {:error, "invalid options given to html_multi_themes: #{inspect(error)}"}
    end
  end

  def formatter_type({:terminal, options}) when is_list(options) do
    schema = [
      language: [type: {:or, [:string, nil]}, default: nil],
      theme: [type: {:or, [{:struct, Lumis.Theme}, :string, nil]}, default: nil],
      background: [type: {:or, [:string, {:in, [:theme]}, nil]}, default: nil],
      width: [type: {:or, [:pos_integer, nil]}, default: nil],
      highlight_lines: [
        type:
          {:or,
           [
             nil,
             map: [
               lines: [type: {:list, {:custom, Lumis, :highlight_lines_type, []}}],
               background: [type: {:or, [:string, nil]}, default: nil]
             ]
           ]},
        default: nil
      ],
      line_numbers: [type: :boolean, default: false]
    ]

    case NimbleOptions.validate(options, schema) do
      {:ok, validated_opts} ->
        {:ok, {:terminal, convert_terminal_options(validated_opts)}}

      {:error, error} ->
        {:error, "invalid options given to terminal: #{inspect(error)}"}
    end
  end

  def formatter_type({:bbcode_scoped, options}) when is_list(options) do
    schema = [
      language: [type: {:or, [:string, nil]}, default: nil],
      highlight_lines: [
        type:
          {:or,
           [
             nil,
             map: [lines: [type: {:list, {:custom, Lumis, :highlight_lines_type, []}}]]
           ]},
        default: nil
      ]
    ]

    case NimbleOptions.validate(options, schema) do
      {:ok, validated_opts} ->
        {:ok, {:bbcode_scoped, convert_bbcode_options(validated_opts)}}

      {:error, error} ->
        {:error, "invalid options given to bbcode_scoped: #{inspect(error)}"}
    end
  end

  def formatter_type(formatter) when is_atom(formatter) do
    formatter_type({formatter, []})
  end

  def formatter_type({formatter, options}) when is_atom(formatter) and is_list(options) do
    cond do
      not Keyword.keyword?(options) ->
        {:error, "custom formatter options must be a keyword list"}

      not Code.ensure_loaded?(formatter) ->
        {:error, "custom formatter module is not available: #{inspect(formatter)}"}

      not function_exported?(formatter, :render, 3) ->
        {:error, "custom formatter must export render/3: #{inspect(formatter)}"}

      true ->
        {:ok, {formatter, Keyword.put_new(options, :language, nil)}}
    end
  end

  def formatter_type(other) do
    {:error, "invalid formatter option: #{inspect(other)}"}
  end

  @doc false
  def html_attrs_type(attrs) when is_list(attrs) do
    if Enum.all?(attrs, &html_attr?/1),
      do: unnameable(attrs),
      else: {:error, @html_attrs_error}
  end

  def html_attrs_type(_attrs), do: {:error, @html_attrs_error}

  defp html_attr?({name, value}) when is_atom(name) or is_binary(name),
    do: is_binary(value) or is_boolean(value)

  defp html_attr?(_attr), do: false

  defp unnameable(attrs) do
    case Enum.find(attrs, &(not HTML.valid_attr_name?(to_string(elem(&1, 0))))) do
      nil -> {:ok, attrs}
      {name, _value} -> {:error, "`#{name}` is not a name HTML can carry on an attribute"}
    end
  end

  @position {:tuple, [:non_neg_integer, :non_neg_integer]}

  @annotation_schema [
    offset: [
      type: {:tuple, [:non_neg_integer, :non_neg_integer]},
      doc: "Half-open range of absolute UTF-8 byte offsets, as `{start, end}`."
    ],
    position: [
      type: {:tuple, [@position, @position]},
      doc:
        "Half-open range of zero-based lines and UTF-8 byte columns, " <>
          "as `{{line, column}, {line, column}}`."
    ],
    data: [type: :any, default: nil, doc: "Any term, passed to the formatter untouched."]
  ]

  @doc false
  def annotations_type(annotations) when is_list(annotations) do
    annotations
    |> Enum.with_index()
    |> Enum.reduce_while({:ok, []}, fn {annotation, index}, {:ok, acc} ->
      case validate_annotation(annotation, index) do
        {:ok, normalized} -> {:cont, {:ok, [normalized | acc]}}
        {:error, message} -> {:halt, {:error, message}}
      end
    end)
    |> case do
      {:ok, normalized} -> {:ok, Enum.reverse(normalized)}
      error -> error
    end
  end

  def annotations_type(_annotations), do: {:error, "annotations must be a list"}

  defp validate_annotation(annotation, index) when is_list(annotation) do
    with {:ok, opts} <- NimbleOptions.validate(annotation, @annotation_schema),
         {:ok, range} <- annotation_range(opts, index) do
      {:ok, Tuple.insert_at(range, tuple_size(range), opts[:data])}
    else
      {:error, %NimbleOptions.ValidationError{} = error} ->
        {:error, "annotation #{index}: #{Exception.message(error)}"}

      {:error, message} ->
        {:error, message}
    end
  end

  defp validate_annotation(_annotation, index) do
    {:error, "annotation #{index} must be a keyword list with :offset or :position"}
  end

  # Exactly one of the two range keys, so there is one way to spell a range.
  defp annotation_range(opts, index) do
    case {Keyword.fetch(opts, :offset), Keyword.fetch(opts, :position)} do
      {{:ok, {start, stop}}, :error} when stop >= start ->
        {:ok, {:offset, start, stop}}

      {{:ok, {start, stop}}, :error} ->
        {:error,
         "annotation #{index} offset range start must not be after its end: #{start}..#{stop}"}

      {:error, {:ok, {start, stop}}} ->
        validate_position_range(start, stop, index)

      {:error, :error} ->
        {:error, "annotation #{index} needs an :offset or a :position range"}

      {{:ok, _offset}, {:ok, _position}} ->
        {:error, "annotation #{index} sets both :offset and :position, which is ambiguous"}
    end
  end

  defp validate_position_range(start, stop, index) do
    if start <= stop do
      {:ok, {:position, start, stop}}
    else
      {:error,
       "annotation #{index} position range start must not be after its end: " <>
         "#{inspect(start)}..#{inspect(stop)}"}
    end
  end

  @doc false
  defp convert_html_inline_options(opts) do
    with {:ok, opts} <- convert_highlight_lines_inline(opts) do
      convert_header(opts)
    end
  end

  @doc false
  defp convert_html_linked_options(opts) do
    with {:ok, opts} <- convert_highlight_lines_linked(opts) do
      convert_header(opts)
    end
  end

  defp convert_html_multi_themes_options(opts) do
    with {:ok, opts} <- validate_and_convert_themes(opts),
         {:ok, opts} <- convert_highlight_lines_inline(opts) do
      convert_header(opts)
    end
  end

  defp validate_and_convert_themes(opts) do
    case opts[:themes] do
      nil ->
        {:error, "themes option is required for html_multi_themes"}

      [] ->
        {:error, "themes list cannot be empty"}

      themes when is_list(themes) ->
        convert_themes_keyword_list(themes, opts)

      _ ->
        {:error, "themes must be a keyword list"}
    end
  end

  defp convert_themes_keyword_list(themes, opts) do
    themes
    |> Enum.reduce_while({:ok, []}, fn {id, theme_value}, {:ok, acc} ->
      case resolve_theme(theme_value) do
        {:ok, theme_struct} ->
          {:cont, {:ok, [{id, theme_struct} | acc]}}

        {:error, reason} ->
          {:halt, {:error, "failed to resolve theme #{inspect(id)}: #{reason}"}}
      end
    end)
    |> case do
      {:ok, resolved_themes} ->
        {:ok, Keyword.put(opts, :themes, Enum.reverse(resolved_themes))}

      {:error, _} = error ->
        error
    end
  end

  defp resolve_theme(%Lumis.Theme{} = theme), do: {:ok, theme}

  defp resolve_theme(theme_name) when is_binary(theme_name) do
    case Lumis.Theme.get(theme_name) do
      nil -> {:error, "theme '#{theme_name}' not found"}
      theme -> {:ok, theme}
    end
  end

  defp resolve_theme(other) do
    {:error, "expected theme name (string) or Lumis.Theme struct, got: #{inspect(other)}"}
  end

  @doc false
  defp convert_highlight_lines_inline(opts) do
    case opts[:highlight_lines] do
      nil ->
        {:ok, opts}

      hl ->
        put_inline_highlight_lines(opts, hl)
    end
  end

  defp put_inline_highlight_lines(opts, hl) do
    with {:ok, lines} <- Lumis.LineSpec.encode(hl[:lines] || []) do
      opts
      |> Keyword.put(:highlight_lines, %Lumis.HTMLInlineHighlightLines{
        lines: lines,
        style: inline_highlight_style(hl[:style]),
        class: hl[:class]
      })
      |> then(&{:ok, &1})
    end
  end

  defp inline_highlight_style(:theme), do: :theme
  defp inline_highlight_style(style) when is_binary(style), do: {:style, %{style: style}}
  defp inline_highlight_style(nil), do: nil
  defp inline_highlight_style(_other), do: :theme

  @doc false
  defp convert_highlight_lines_linked(opts) do
    case opts[:highlight_lines] do
      nil ->
        {:ok, opts}

      hl ->
        with {:ok, lines} <- Lumis.LineSpec.encode(hl[:lines] || []) do
          class = hl[:class] || "l-highlighted"

          opts
          |> Keyword.put(:highlight_lines, %Lumis.HTMLLinkedHighlightLines{
            lines: lines,
            class: class
          })
          |> then(&{:ok, &1})
        end
    end
  end

  # A line spec always encodes, so unlike the HTML converters these two cannot
  # fail and hand back the options rather than a result tuple.
  defp convert_terminal_options(opts) do
    case opts[:highlight_lines] do
      nil ->
        opts

      hl ->
        Keyword.put(opts, :highlight_lines, %Lumis.TerminalHighlightLines{
          lines: Lumis.LineSpec.encode!(hl[:lines] || []),
          background: hl[:background]
        })
    end
  end

  defp convert_bbcode_options(opts) do
    case opts[:highlight_lines] do
      nil ->
        opts

      hl ->
        Keyword.put(opts, :highlight_lines, %Lumis.BBCodeHighlightLines{
          lines: Lumis.LineSpec.encode!(hl[:lines] || [])
        })
    end
  end

  @doc false
  defp convert_header(opts) do
    case opts[:header] do
      nil ->
        {:ok, opts}

      %{open_tag: open_tag, close_tag: close_tag} ->
        opts
        |> Keyword.put(:header, %Lumis.HTMLElement{
          open_tag: open_tag,
          close_tag: close_tag
        })
        |> then(&{:ok, &1})

      _ ->
        {:error,
         "invalid value for :header option, must be a map with :open_tag and :close_tag keys"}
    end
  end

  @doc false
  def highlight_lines_type(line) when is_integer(line) do
    if line?(line), do: {:ok, line}, else: {:error, "invalid highlight line: #{line}"}
  end

  def highlight_lines_type(%Range{first: first, last: last, step: step} = range) do
    max_step = Bitwise.bsl(1, 8 * :erlang.system_info(:wordsize) - 1)

    if line?(first) and line?(last) and is_integer(step) and step >= -max_step and
         step < max_step,
       do: {:ok, range},
       else: {:error, "invalid highlight line range: #{inspect(range)}"}
  end

  def highlight_lines_type(other),
    do: {:error, "invalid highlight line type: #{inspect(other)}"}

  defp line?(line),
    do:
      is_integer(line) and line >= 0 and line < Bitwise.bsl(1, 8 * :erlang.system_info(:wordsize))

  @typedoc """
  #{NimbleOptions.docs(@options_schema)}

  See each option type for more info.
  """
  @type options() :: [unquote(NimbleOptions.option_typespec(@options_schema))]

  @doc """
  Returns the default options, omitting deprecated options.
  """
  @spec default_options() :: options()
  def default_options, do: validate_options!([])

  @typedoc "What Lumis knows about one language."
  @type language_info :: %{
          id: String.t(),
          name: String.t(),
          parser: String.t() | nil,
          package_name: String.t() | nil,
          aliases: [String.t()],
          extensions: [String.t()],
          globs: [String.t()],
          emacs_modes: [String.t()],
          shebangs: [String.t()]
        }

  @doc "Use `Lumis.Languages.available/0`."
  @deprecated "Use Lumis.Languages.available/0 instead"
  @spec available_languages() :: [language_info()]
  def available_languages, do: Lumis.Languages.available()

  @doc "Use `Lumis.Languages.loaded/0`."
  @deprecated "Use Lumis.Languages.loaded/0 instead"
  @spec loaded_languages() :: [id :: String.t()]
  def loaded_languages, do: Lumis.Languages.loaded()

  @typedoc "A built-in theme's name and appearance, without its highlight data."
  @type theme_info :: %{name: String.t(), appearance: String.t()}

  @doc "Use `Lumis.Theme.available/0`."
  @deprecated "Use Lumis.Theme.available/0 instead"
  @spec available_themes() :: [theme_info()]
  def available_themes, do: Lumis.Theme.available()

  @doc """
  Reads the options in a Markdown code fence's meta, the info string after its
  language.

  Words are separated by ASCII whitespace and split into a name and a value at
  their first `=`. Double or single quotes group text with spaces in it and are
  removed; inside double quotes `\\"` and `\\\\` escape, and any other backslash
  is kept. A quote with no closing match is ordinary text.

  When a recognised name appears more than once, the last one wins. A malformed
  part of `highlight_lines` is dropped on its own, so one typo does not turn the
  rest off.

  ## Example

      iex> meta = Lumis.parse_code_fence_meta(~s(highlight_lines="1, 3-5" theme=github_dark title="app.ex"))
      iex> {meta.theme, meta.highlight_lines, meta.unrecognized}
      {"github_dark", [1..1, 3..5], [{"title", "app.ex"}]}

  """
  @spec parse_code_fence_meta(String.t()) :: Lumis.CodeFenceMeta.t()
  def parse_code_fence_meta(meta) when is_binary(meta) do
    parsed = Lumis.Native.parse_code_fence_meta(meta)

    %Lumis.CodeFenceMeta{
      theme: parsed.theme,
      pre_class: parsed.pre_class,
      highlight_lines:
        parsed.highlight_lines &&
          Enum.map(parsed.highlight_lines, fn {first, last} -> first..last end),
      highlight_lines_style:
        if(parsed.highlight_lines_style == "theme",
          do: :theme,
          else: parsed.highlight_lines_style
        ),
      highlight_lines_class: parsed.highlight_lines_class,
      include_highlights: parsed.include_highlights,
      unrecognized: parsed.unrecognized
    }
  end

  @deprecated "Use highlight/2 instead"
  def highlight(language, source, options) do
    IO.warn("""
      passing the language in the first argument is deprecated, use the formatter language option instead:

        Lumis.highlight("import Kernel", formatter: {:html_inline, language: "elixir"})

    """)

    {_, options} =
      Keyword.get_and_update(options, :theme, fn
        nil -> {nil, nil}
        current -> {current, String.capitalize(current)}
      end)

    options = put_formatter_language(options, language)

    highlight(source, options)
  end

  @deprecated "Use highlight!/2 instead"
  def highlight!(language, source, options) do
    IO.warn("""
      passing the language in the first argument is deprecated, use the formatter language option instead:

        Lumis.highlight!("import Kernel", formatter: {:html_inline, language: "elixir"})

    """)

    {_, options} =
      Keyword.get_and_update(options, :theme, fn
        nil -> {nil, nil}
        current -> {current, String.capitalize(current)}
      end)

    options = put_formatter_language(options, language)
    highlight!(source, options)
  end

  @doc """
  Highlights `source` code and outputs into a formatted string.

  A language whose parser is not installed as a dependency renders as plain text.

  Invalid *options* still raise, because those are a caller mistake rather than
  a runtime condition.

  ## Options

  See `t:options/0`.

  ## Examples

  Defining the language name:

      iex> Lumis.highlight("Atom.to_string(:elixir)", formatter: {:html_inline, language: "elixir"})
      {
        :ok,
        <pre class="lumis" style="color: #abb2bf; background-color: #282c34;"><code class="language-elixir" translate="no" tabindex="0"><span class="l-line" data-line="1"><span style="color: #e5c07b;">Atom</span><span style="color: #56b6c2;">.</span><span style="color: #61afef;">to_string</span><span style="color: #c678dd;">(</span><span style="color: #e06c75;">:elixir</span><span style="color: #c678dd;">)</span></span></code></pre>
      }

  Guessing the language based on the provided source code:

      iex> Lumis.highlight("#!/usr/bin/env bash\\nID=1")
      {:ok, "<pre class=\"lumis\" ...><code class=\"language-bash\" ...>...</code></pre>"}

  With custom options:

      iex> Lumis.highlight("Atom.to_string(:elixir)", formatter: {:html_inline, language: "example.ex", pre_class: "example-elixir"})
      {:ok, "<pre class=\"lumis example-elixir\" ...><code ...>...</code></pre>"}

  Terminal formatter:

      iex> Lumis.highlight("Atom.to_string(:elixir)", formatter: {:terminal, language: "elixir"})
      {:ok, "\e[0m\e[38;2;229;192;123mAtom\e[0m\e[0m\e[38;2;86;182;194m.\e[0m\e[0m\e[38;2;97;175;239mto_string\e[0m\e[0m\e[38;2;198;120;221m(\e[0m\e[0m\e[38;2;224;108;117m:elixir\e[0m\e[0m\e[38;2;198;120;221m)\e[0m"}

  Highlighting specific lines in HTML Inline formatter:

      iex> code = \"""
      ...> defmodule Example do
      ...>   @lang = :elixir
      ...>   def lang, do: @lang
      ...> end
      ...> \"""
      iex> highlight_lines = %{lines: [2]}
      iex> Lumis.highlight(code, formatter: {:html_inline, language: "elixir", highlight_lines: highlight_lines})
      # Line 2 will be highlighted with the theme's `highlighted` style:
      <span class=\"l-line\" style=\"display: inline-block; width: 100%; min-height: 1lh; vertical-align: top; background-color: #414858;\" data-line=\"2\">...</span>

  Highlighting specific lines in HTML Linked formatter:
      
      iex> code = \"""
      ...> defmodule Example do
      ...>   @lang = :elixir
      ...>   def lang, do: @lang
      ...> end
      ...> \"""
      iex> highlight_lines = %{lines: [2]}
      iex> Lumis.highlight(code, formatter: {:html_linked, language: "elixir", highlight_lines: highlight_lines})
      # Line 2 will contain a `l-highlighted` class:
      <span class=\"l-line l-highlighted\" data-line=\"2\">...

  Wrapping with custom HTML:

      iex> header = %{
      ...>   open_tag: "<figure><span>file: example.exs</span>",
      ...>   close_tag: "</figure>"
      ...> }
      iex> Lumis.highlight("IO.puts('hello')", formatter: {:html_inline, language: "elixir", header: header})
      {:ok, "<figure><span>file: example.exs</span><pre...><code ...>...</code></pre></figure>"}

  See https://docs.rs/lumis/latest/lumis/fn.highlight.html for more info.

  """
  @spec highlight(String.t(), options()) ::
          {:ok, String.t()} | {:error, Lumis.RenderError.t()}
  def highlight(source, options \\ [])

  def highlight(source, options) when is_binary(source) and is_list(options) do
    options = validate_options!(options)
    {formatter, formatter_options} = Keyword.fetch!(options, :formatter)

    if formatter in @built_in_formatters do
      Lumis.Application.configure_store()

      source
      |> Lumis.Native.highlight(rust_options!(options))
      |> describe_highlight_result()
    else
      render_with_custom_formatter(source, formatter, formatter_options, options)
    end
  end

  def highlight(language, source)
      when is_binary(language) and is_binary(source) do
    highlight(source, language: language)
  end

  # The NIF fell back to plain text and hands over why. Logging it would repeat
  # on every render of every file in that language; `Lumis.Languages.load/1` is
  # where a caller asks whether a parser is there.
  defp describe_highlight_result({:degraded, output, _failure}), do: {:ok, output}

  defp describe_highlight_result({:degraded, language, events, _failure}),
    do: {:ok, language, events, nil}

  defp describe_highlight_result({:error, {:render, fields}}) do
    {:error, struct!(Lumis.RenderError, fields)}
  end

  defp describe_highlight_result(other), do: other

  @doc """
  Validates the given options against the options schema.

  This function validates the provided options using NimbleOptions and the defined schema.
  It ensures that all options are valid and properly typed before being passed to the
  highlighting functions.

  Multi-theme names resolve to `Lumis.Theme` structs while `:themes` remains a
  keyword list with the original identifiers.

  ## Examples

      iex> options = Lumis.validate_options!(formatter: {:html_inline, language: "elixir"})
      iex> options[:formatter] |> elem(1) |> Keyword.fetch!(:language)
      "elixir"

  """
  @spec validate_options!(options()) :: options()
  def validate_options!(options) do
    options
    |> NimbleOptions.validate!(@options_schema)
    |> normalize_formatter_language()
  end

  @doc false
  def rust_options!(options) do
    {formatter, formatter_opts} = options[:formatter]
    {language, formatter_opts} = Keyword.pop(formatter_opts, :language)

    options =
      options
      |> Keyword.delete(:language)

    {theme, options} = Keyword.pop(options, :theme)
    theme = build_theme(theme || Keyword.get(formatter_opts, :theme))

    {pre_class, options} = Keyword.pop(options, :pre_class)
    pre_class = pre_class || Keyword.get(formatter_opts, :pre_class)

    {inline_style, options} = Keyword.pop(options, :inline_style)

    {formatter, formatter_opts} =
      case inline_style do
        true ->
          {:ok, {_type, default_opts}} = formatter_type(:html_inline)
          {:html_inline, Keyword.merge(default_opts, formatter_opts)}

        false ->
          {:ok, {_type, default_opts}} = formatter_type(:html_linked)
          {:html_linked, Keyword.merge(default_opts, formatter_opts)}

        nil ->
          {formatter, formatter_opts}
      end

    rust_formatter =
      convert_formatter_for_nif(
        formatter,
        Map.merge(Map.new(formatter_opts), %{theme: theme, pre_class: pre_class})
      )

    options
    |> Keyword.put(:language, language)
    |> Keyword.put(:formatter, rust_formatter)
    |> Keyword.update(:budget, budget_for_nif([]), &budget_for_nif/1)
    |> Keyword.update(:lines, nil, &lines_for_nif/1)
    |> Map.new()
  end

  defp lines_for_nif(nil), do: nil
  defp lines_for_nif(lines), do: Lumis.LineSpec.encode!(lines)

  # The NIF decodes a map, so the nested keyword list crosses as one.
  defp budget_for_nif(budget) do
    %{
      time_limit: Keyword.get(budget, :time_limit),
      match_limit: Keyword.get(budget, :match_limit)
    }
  end

  defp render_with_custom_formatter(source, formatter, formatter_options, options) do
    language = Keyword.get(formatter_options, :language)

    case highlight_events_for_render(source, language, options) do
      {:error, _reason} = error ->
        error

      {:ok, language, events, budget} ->
        # `:language` is whatever the caller named, which is nothing when they
        # let Lumis detect it. A formatter has to label its output, so it is
        # handed the language highlighting actually used.
        formatter_options =
          formatter_options
          |> Keyword.put(:language, language)
          |> Keyword.put(:budget_exhausted, budget)

        render_custom(formatter, source, events, formatter_options)
    end
  end

  # A raise in caller code, or a return that is not iodata, comes back as an
  # error so `highlight/2` keeps its `{:error, _}` contract and only
  # `highlight!/2` raises.
  defp render_custom(formatter, source, events, formatter_options) do
    output =
      formatter.render(source, events, formatter_options)
      |> IO.iodata_to_binary()

    {:ok, output}
  rescue
    exception ->
      detail =
        "#{inspect(formatter)}.render/3: " <>
          Exception.format_banner(:error, exception, __STACKTRACE__)

      {:error, %Lumis.RenderError{reason: :custom_formatter, detail: detail}}
  end

  defp normalize_formatter_language(options) do
    language = Keyword.get(options, :language)
    {formatter, formatter_opts} = Keyword.fetch!(options, :formatter)

    formatter_language = Keyword.get(formatter_opts, :language)
    formatter_opts = Keyword.put(formatter_opts, :language, formatter_language || language)

    Keyword.put(options, :formatter, {formatter, formatter_opts})
  end

  defp put_formatter_language(options, language) do
    {formatter, options} = Keyword.pop(options, :formatter)

    formatter =
      case formatter do
        nil -> {:html_inline, [language: language]}
        {name, opts} when is_list(opts) -> {name, Keyword.put_new(opts, :language, language)}
        name when is_atom(name) -> {name, [language: language]}
      end

    Keyword.put(options, :formatter, formatter)
  end

  @doc false
  def build_theme(theme) do
    cond do
      match?(%Theme{}, theme) ->
        {:theme, theme}

      is_binary(theme) && String.contains?(theme, " ") ->
        Logger.warning("""
        Helix themes are deprecated, use Neovim theme names instead.

        See `Lumis.Theme.available/0` for a list of available themes.
        """)

        theme
        |> String.downcase()
        |> String.replace(" ", "")
        |> then(&{:string, &1})

      is_binary(theme) ->
        theme
        |> String.downcase()
        |> then(&{:string, &1})

      :else ->
        nil
    end
  end

  defp convert_formatter_for_nif(:html_inline, opts) do
    opts =
      opts |> convert_theme_for_nif() |> convert_attrs_for_nif() |> Map.put_new(:italic, true)

    {:html_inline,
     Map.take(opts, [
       :structure,
       :theme,
       :pre_class,
       :pre_attrs,
       :code_attrs,
       :italic,
       :include_highlights,
       :highlight_lines,
       :line_numbers,
       :header
     ])}
  end

  defp convert_formatter_for_nif(:html_linked, opts) do
    opts = convert_attrs_for_nif(opts)

    {:html_linked,
     Map.take(opts, [
       :structure,
       :pre_class,
       :pre_attrs,
       :code_attrs,
       :highlight_lines,
       :line_numbers,
       :header
     ])}
  end

  defp convert_formatter_for_nif(:terminal, opts) do
    opts = convert_theme_for_nif(opts)

    opts =
      case opts[:background] do
        :theme -> Map.put(opts, :background, :theme)
        color when is_binary(color) -> Map.put(opts, :background, {:string, color})
        nil -> Map.put(opts, :background, nil)
      end

    {:terminal, Map.take(opts, [:theme, :background, :width, :highlight_lines, :line_numbers])}
  end

  defp convert_formatter_for_nif(:bbcode_scoped, opts) do
    {:bbcode_scoped, Map.take(opts, [:highlight_lines])}
  end

  defp convert_formatter_for_nif(:html_multi_themes, opts) do
    opts =
      opts
      |> convert_attrs_for_nif()
      |> Map.put_new(:italic, true)
      |> Map.update!(:themes, &Map.new(&1, fn {id, theme} -> {Atom.to_string(id), theme} end))

    {:html_multi_themes,
     Map.take(opts, [
       :structure,
       :themes,
       :default_theme,
       :css_variable_prefix,
       :pre_class,
       :pre_attrs,
       :code_attrs,
       :italic,
       :include_highlights,
       :highlight_lines,
       :line_numbers,
       :header
     ])}
  end

  defp convert_attrs_for_nif(opts) do
    opts
    |> Map.update(:pre_attrs, [], &encode_html_attrs/1)
    |> Map.update(:code_attrs, [], &encode_html_attrs/1)
  end

  defp encode_html_attrs(attrs) do
    Enum.map(attrs, fn {name, value} -> {to_string(name), value} end)
  end

  defp convert_theme_for_nif(opts) do
    case opts[:theme] do
      {:theme, %Theme{} = theme} ->
        Map.put(opts, :theme, {:theme, theme})

      {:string, theme_name} when is_binary(theme_name) ->
        Map.put(opts, :theme, {:string, theme_name})

      nil ->
        Map.put(opts, :theme, nil)

      theme_name when is_binary(theme_name) ->
        Map.put(opts, :theme, {:string, theme_name})
    end
  end

  @doc """
  Same as `highlight/2` but raises `Lumis.HighlightError` in case of failure.
  """
  @spec highlight!(String.t(), keyword()) :: String.t()
  def highlight!(source, options \\ [])

  def highlight!(source, options) when is_binary(source) and is_list(options) do
    case highlight(source, options) do
      {:ok, highlighted} -> highlighted
      {:error, error} -> raise Lumis.HighlightError, error: error
    end
  end

  def highlight!(language, source)
      when is_binary(language) and is_binary(source) do
    highlight!(source, language: language)
  end

  @typedoc """
  Options for `highlight_events/3`.

  #{NimbleOptions.docs(@highlight_options)}
  """
  @type highlight_events_options() :: [
          unquote(NimbleOptions.option_typespec(@highlight_options))
        ]

  @doc """
  Highlights `source` into the event stream a custom formatter receives, without
  rendering it.

  Reach for it when a formatter's single string is the wrong shape for the
  result, such as one HTML fragment per line:

      {:ok, events} = Lumis.highlight_events(source, "elixir")
      Lumis.Formatter.HTML.render_lines_from_events(source, events, attrs)

  `language` is a language name, a file name or path, or `nil` to detect it from
  `source`. A language whose parser is not installed comes back as one plain
  `:source` event.

  ## Options

  See `t:highlight_events_options/0`.

  ## Example

      iex> {:ok, events} = Lumis.highlight_events("x = 1", "elixir")
      iex> Enum.take(events, 3)
      [{:start, %{scope: "variable", language: "elixir"}}, {:source, %{start: 0, end: 1}}, :end]

  """
  @spec highlight_events(String.t(), String.t() | nil, highlight_events_options()) ::
          {:ok, [Lumis.Formatter.event(term())]} | {:error, Lumis.RenderError.t()}
  def highlight_events(source, language, options \\ [])
      when is_binary(source) and (is_binary(language) or is_nil(language)) and is_list(options) do
    options = NimbleOptions.validate!(options, @highlight_options)

    with {:ok, _language, events, _budget} <-
           highlight_events_for_render(source, language, options) do
      {:ok, events}
    end
  end

  @doc """
  Same as `highlight_events/3` but raises `Lumis.HighlightError` in case of failure.
  """
  @spec highlight_events!(String.t(), String.t() | nil, highlight_events_options()) ::
          [Lumis.Formatter.event(term())]
  def highlight_events!(source, language, options \\ []) do
    case highlight_events(source, language, options) do
      {:ok, events} -> events
      {:error, error} -> raise Lumis.HighlightError, error: error
    end
  end

  @doc """
  Lists the named functions, methods, classes, types and top-level variables in
  `source`.

  Use it to say which function a line is in, or which definitions a change
  touches. Definitions come in source order, each after the one around it, and
  `:parent` is the index of that one. The last definition whose `:lines` contain
  a line is the innermost one there.

  `language` is a language name, a file name or path, or `nil` to detect it from
  `source`.

  Returns `{:error, %Lumis.OutlineError{reason: :no_query}}` for a language Lumis
  cannot outline, so `{:ok, []}` means that `source` has no named definitions.
  Returns a `Lumis.ParserError` when the language's parser could not be loaded.

  ## Example

      iex> source = "defmodule Store do\\n  def load(id), do: id\\nend\\n"
      iex> {:ok, definitions} = Lumis.outline(source, "elixir")
      iex> Enum.map(definitions, &{&1.kind, &1.name, &1.lines, &1.parent})
      [{:module, "Store", 1..3, nil}, {:function, "load", 2..2, 0}]

  """
  @spec outline(String.t(), String.t() | nil) ::
          {:ok, [Lumis.Definition.t()]}
          | {:error, Lumis.OutlineError.t() | Lumis.ParserError.t()}
  def outline(source, language)
      when is_binary(source) and (is_binary(language) or is_nil(language)) do
    Lumis.Application.configure_store()

    case Lumis.Native.outline(source, language) do
      {:ok, definitions} -> {:ok, definitions}
      {:error, {:outline, fields}} -> {:error, struct!(Lumis.OutlineError, fields)}
      {:error, {:parser, fields}} -> {:error, Lumis.ParserError.from_nif(fields)}
    end
  end

  @doc """
  Same as `outline/2` but raises the error in case of failure.
  """
  @spec outline!(String.t(), String.t() | nil) :: [Lumis.Definition.t()]
  def outline!(source, language) do
    case outline(source, language) do
      {:ok, definitions} -> definitions
      {:error, error} -> raise error
    end
  end

  @doc """
  Returns whether `outline/2` has a query for `language`.

  The parser is not loaded, so this is cheap to ask for every file before
  outlining any. It is `false` for plain text, for a name no language has, for a
  language whose parser is not installed, and when the installed `lumis_queries`
  is older than the language's outline query.

  ## Example

      iex> Lumis.has_outline?("elixir")
      true

      iex> Lumis.has_outline?("json")
      false

  """
  @spec has_outline?(String.t()) :: boolean()
  def has_outline?(language) when is_binary(language) do
    Lumis.Application.configure_store()
    Lumis.Native.has_outline(language)
  end

  defp highlight_events_for_render(source, language, options) do
    Lumis.Application.configure_store()

    result =
      Lumis.Native.highlight_events(source, %{
        language: language,
        annotations: Keyword.fetch!(options, :annotations),
        rainbow_brackets: Keyword.fetch!(options, :rainbow_brackets),
        word_diff: Keyword.fetch!(options, :word_diff),
        lines: options |> Keyword.fetch!(:lines) |> lines_for_nif(),
        budget: budget_for_nif(Keyword.fetch!(options, :budget))
      })

    describe_highlight_result(result)
  end
end
