; Upstream has no injections for <script> and <style>. The pinned grammar
; parses their contents as HEEx, so a body is one (text) node only when it
; has no {, < or &: inject JavaScript and CSS there. A body with braces is
; split into text and expression nodes, which needs the grammar to treat it
; as raw text (phoenixframework/tree-sitter-heex#37).
((tag
  (start_tag
    (tag_name) @_tag_name)
  .
  (text) @injection.content
  .
  (end_tag))
  (#eq? @_tag_name "script")
  (#set! injection.language "javascript"))

((tag
  (start_tag
    (tag_name) @_tag_name)
  .
  (text) @injection.content
  .
  (end_tag))
  (#eq? @_tag_name "style")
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
  (#lua-match? @_attribute_name "^on%l+$")
  (#set! injection.language "javascript"))
