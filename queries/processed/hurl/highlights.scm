; This file is auto-generated. Do not edit.
; Upstream's query, with every pattern rooted at `(_ field: _)` rooted at the nodes that have the
; field instead. Tree-sitter does not update its count of wildcard-rooted patterns when one is
; disabled (tree-sitter/tree-sitter#5932), and Lumis disables every highlight pattern in the query
; it reads repeated injections from, so upstream's text makes the cursor read past the pattern list.
; Patterns that only set Neovim metadata are left out.
; Delete this file once the pinned tree-sitter fixes that.
[
  (key_string)
  (json_key_string)
] @property

[
  (asserts_section
    section_header: _ @module)
  (basic_auth_section
    section_header: _ @module)
  (captures_section
    section_header: _ @module)
  (cookies_section
    section_header: _ @module)
  (form_params_section
    section_header: _ @module)
  (multipart_form_data_section
    section_header: _ @module)
  (options_section
    section_header: _ @module)
  (query_string_params_section
    section_header: _ @module)
]

[
  "\\"
  (regex_escaped_char)
  (quoted_string_escaped_char)
  (key_string_escaped_char)
  (value_string_escaped_char)
  (oneline_string_escaped_char)
  (filename_escaped_char)
  (filename_password_escaped_char)
  (json_string_escaped_char)
] @string.escape

[
  (certificate_query
    query_name: _ @function.builtin)
  (cookie_query
    query_name: _ @function.builtin)
  (header_query
    query_name: _ @function.builtin)
  (jsonpath_query
    query_name: _ @function.builtin)
  (regex_query
    query_name: _ @function.builtin)
  (simple_query
    query_name: _ @function.builtin)
  (variable_query
    query_name: _ @function.builtin)
  (xpath_query
    query_name: _ @function.builtin)
]

[
  (argument_filter
    filter_key: _ @function.builtin)
  (nth_filter
    filter_key: _ @function.builtin)
  (regex_filter
    filter_key: _ @function.builtin)
  (replace_filter
    filter_key: _ @function.builtin)
  (replace_regex_filter
    filter_key: _ @function.builtin)
  (simple_filter_key
    filter_key: _ @function.builtin)
  (split_filter
    filter_key: _ @function.builtin)
  (xpath_filter
    filter_key: _ @function.builtin)
]

(function) @function.builtin

"null" @constant.builtin

[
  (boolean_option
    option_key: _ @constant.builtin)
  (ca_certificate_option
    option_key: _ @constant.builtin)
  (cert_option
    option_key: _ @constant.builtin)
  (client_key_option
    option_key: _ @constant.builtin)
  (count_option
    option_key: _ @constant.builtin)
  (duration_option
    option_key: _ @constant.builtin)
  (integer_option
    option_key: _ @constant.builtin)
  (string_option
    option_key: _ @constant.builtin)
  (variable_option
    option_key: _ @constant.builtin)
  (verbosity_option
    option_key: _ @constant.builtin)
]

(verbosity_option
  level: _ @constant.builtin)

[
  (boolean)
  (json_boolean)
] @boolean

(variable_name) @variable

"not" @keyword.operator

[
  (contain_predicate
    predicate_name: _ @keyword.operator)
  (end_with_predicate
    predicate_name: _ @keyword.operator)
  (equal_predicate
    predicate_name: _ @keyword.operator)
  (greater_or_equal_predicate
    predicate_name: _ @keyword.operator)
  (greater_predicate
    predicate_name: _ @keyword.operator)
  (include_predicate
    predicate_name: _ @keyword.operator)
  (less_or_equal_predicate
    predicate_name: _ @keyword.operator)
  (less_predicate
    predicate_name: _ @keyword.operator)
  (match_predicate
    predicate_name: _ @keyword.operator)
  (not_equal_predicate
    predicate_name: _ @keyword.operator)
  (simple_predicate
    predicate_name: _ @keyword.operator)
  (start_with_predicate
    predicate_name: _ @keyword.operator)
]

"redact" @keyword

[
  "=="
  "!="
  ">"
  ">="
  "<"
  "<="
] @operator

[
  (integer)
  (status)
] @number

[
  (float)
  (json_number)
] @number.float

[
  ":"
  ","
] @punctuation.delimiter

[
  "["
  "]"
  "{"
  "}"
] @punctuation.bracket

[
  "{{"
  "}}"
] @punctuation.special

[
  (value_string)
  (quoted_string)
  (json_string)
  (oneline_string)
  (multiline_string_content)
  (xml_attribute_value)
  (xml_cdata)
] @string

[
  "base64,"
  "hex,"
  (version)
  (certificate_attribute)
  (duration_unit)
] @string.special

[
  "file,"
  (file_value)
  (filename)
  (filename_password)
] @string.special.path

(regex) @string.regexp

(multiline_string_type) @type

[
  (comment)
  (xml_comment)
] @comment @spell

(method) @type.builtin

((request
  (value_string) @string.special.url)
  (#trim! @string.special.url 1 1 1 1)
  (#gsub! @string.special.url "^%s*(.-)%s*$" "%1"))

[
  (xml_open_tag
    (xml_name) @tag)
  (xml_close_tag
    (xml_name) @tag)
  (xml_self_closing_tag
    (xml_name) @tag)
]

(xml_attribute
  (xml_name) @tag.attribute)

(xml_open_tag
  [
    "<"
    ">"
  ] @tag.delimiter)

(xml_close_tag
  [
    "</"
    ">"
  ] @tag.delimiter)

(xml_self_closing_tag
  [
    "<"
    "/>"
  ] @tag.delimiter)
