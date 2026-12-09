; This file is auto-generated. Do not edit.
; directives are standalone tags like '<%= @x %>'
;
; partial_expression_values are elixir code that is part of an expression that
; spans multiple directive nodes, so they must be combined. For example:
;     <%= if true do %>
;       <p>hello, tree-sitter!</p>
;     <% end %>
(directive
  [
    (partial_expression_value)
    (ending_expression_value)
  ] @injection.content
  (#set! injection.language "elixir")
  (#set! injection.include-children)
  (#set! injection.combined))

; Regular expression_values do not need to be combined
((directive
  (expression_value) @injection.content)
  (#set! injection.language "elixir"))

; expressions live within HTML tags, and do not need to be combined
;     <link href={ Routes.static_path(..) } />
(expression
  (expression_value) @injection.content
  (#set! injection.language "elixir"))

; HEEx comments
((comment) @injection.content
  (#set! injection.language "comment")
  (#match? @injection.content "TODO|WIP|NOTE|XXX|INFO|DOCS|PERF|TEST|HACK|WARN|FIX|BUG|ERROR|#[0-9]+|https?://"))
; Upstream has no injections for <script> and <style>. The pinned grammar
; parses their contents as HEEx, so a body is one (text) node only when it
; has no {, < or &: inject JavaScript and CSS there. A body with braces is
; split into text and expression nodes, which needs the grammar to treat it
; as raw text (phoenixframework/tree-sitter-heex#37).
; <script> and <style> without a type attribute, as in HTML. The regex steps
; over each attribute and its value, quoted, {expression} or bare, so a
; " type=" inside a value is not taken for one. A colocated hook's
; :type={...} is not a type attribute either.
((tag
  (start_tag) @_start_tag
  .
  (text) @injection.content
  .
  (end_tag))
  (#match? @_start_tag "^<script[\\s/>]")
  (#not-match? @_start_tag "^<script(\\s+(\\{[^}]*\\}|[^\\s=>/\\x22'{}]+(\\s*=\\s*(\\x22[^\\x22]*\\x22|'[^']*'|\\{[^}]*\\}|[^\\s>\\x22'{}]+))?))*\\s+type\\s*=")
  (#set! injection.language "javascript"))

((tag
  (start_tag) @_start_tag
  .
  (text) @injection.content
  .
  (end_tag))
  (#match? @_start_tag "^<style[\\s/>]")
  (#not-match? @_start_tag "^<style(\\s+(\\{[^}]*\\}|[^\\s=>/\\x22'{}]+(\\s*=\\s*(\\x22[^\\x22]*\\x22|'[^']*'|\\{[^}]*\\}|[^\\s>\\x22'{}]+))?))*\\s+type\\s*=")
  (#set! injection.language "css"))

; <script type="module"> and the JavaScript MIME types, <style type="text/css">,
; quoted or not
((tag
  (start_tag
    (tag_name) @_tag_name
    (attribute
      (attribute_name) @_attr
      [
        (attribute_value) @_type
        (quoted_attribute_value
          (attribute_value) @_type)
      ]))
  .
  (text) @injection.content
  .
  (end_tag))
  (#eq? @_tag_name "script")
  (#eq? @_attr "type")
  (#any-of? @_type "module" "text/javascript" "application/javascript")
  (#set! injection.language "javascript"))

((tag
  (start_tag
    (tag_name) @_tag_name
    (attribute
      (attribute_name) @_attr
      [
        (attribute_value) @_type
        (quoted_attribute_value
          (attribute_value) @_type)
      ]))
  .
  (text) @injection.content
  .
  (end_tag))
  (#eq? @_tag_name "style")
  (#eq? @_attr "type")
  (#eq? @_type "text/css")
  (#set! injection.language "css"))

; style="..." and onEVENT="..." attributes, as tree-sitter-heex's own queries
(attribute
  (attribute_name) @_attribute_name
  (quoted_attribute_value
    (attribute_value) @injection.content)
  (#eq? @_attribute_name "style")
  (#set! injection.language "css"))

(attribute
  (attribute_name) @_attribute_name
  (quoted_attribute_value
    (attribute_value) @injection.content)
  (#match? @_attribute_name "^on[a-z]+$")
  (#set! injection.language "javascript"))
