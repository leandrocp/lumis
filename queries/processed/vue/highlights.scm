; This file is auto-generated. Do not edit.
; inherits: html_tags
(tag_name) @tag 

; (erroneous_end_tag_name) @error ; we do not lint syntax errors
(comment) @comment 

(attribute_name) @tag.attribute 

(attribute_value) 

((attribute
  (quoted_attribute_value) @string)
  (#set! priority 99))

(text) 

; Take the tag name from the end tag: a match that has captured the start tag
; blocks all later captures until its element ends.
((element
  (text) @markup.heading
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "title"))

((element
  (text) @markup.heading.1
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "h1"))

((element
  (text) @markup.heading.2
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "h2"))

((element
  (text) @markup.heading.3
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "h3"))

((element
  (text) @markup.heading.4
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "h4"))

((element
  (text) @markup.heading.5
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "h5"))

((element
  (text) @markup.heading.6
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "h6"))

((element
  (text) @markup.strong
  (end_tag
    (tag_name) @_tag))
  (#any-of? @_tag "strong" "b"))

((element
  (text) @markup.italic
  (end_tag
    (tag_name) @_tag))
  (#any-of? @_tag "em" "i"))

((element
  (text) @markup.strikethrough
  (end_tag
    (tag_name) @_tag))
  (#any-of? @_tag "s" "del"))

((element
  (text) @markup.underline
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "u"))

((element
  (text) @markup.raw
  (end_tag
    (tag_name) @_tag))
  (#any-of? @_tag "code" "kbd"))

((element
  (text) @markup.link.label
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "a"))



[
  "<"
  ">"
  "</"
  "/>"
] @tag.delimiter

"=" @operator

[
  "["
  "]"
] @punctuation.bracket

[
  ":"
  "."
] @character.special

[
  (interpolation)
  "@"
] @punctuation.special

(dynamic_directive_inner_value) @variable

(directive_name) @tag.attribute

; Accessing a component object's field
(":"
  .
  (directive_value) @variable.member)

("."
  .
  (directive_value) @property)

; @click is like onclick for HTML
("@"
  .
  (directive_value) @function.method)

; Used in v-slot, declaring position the element should be put in
("#"
  .
  (directive_value) @variable)

(directive_attribute
  (quoted_attribute_value) @punctuation.special)

(directive_modifier) @function.method

