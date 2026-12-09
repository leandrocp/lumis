; Upstream has no injections for <script> and <style>. The pinned grammar
; parses their contents as HEEx, so a body is one (text) node only when it
; has no {, < or &: inject JavaScript and CSS there. A body with braces is
; split into text and expression nodes, which needs the grammar to treat it
; as raw text (phoenixframework/tree-sitter-heex#37).
; <script> and <style> without a type attribute, as in HTML. A colocated
; hook's :type={...} is not one: no whitespace comes right before "type".
((tag
  (start_tag) @_no_type
  .
  (text) @injection.content
  .
  (end_tag))
  (#lua-match? @_no_type "^<script[%s>]")
  (#not-lua-match? @_no_type "%stype%s*=")
  (#set! injection.language "javascript"))

((tag
  (start_tag) @_no_type
  .
  (text) @injection.content
  .
  (end_tag))
  (#lua-match? @_no_type "^<style[%s>]")
  (#not-lua-match? @_no_type "%stype%s*=")
  (#set! injection.language "css"))

; <script type="module"> and the JavaScript MIME types, <style type="text/css">
((tag
  (start_tag
    (tag_name) @_tag_name
    (attribute
      (attribute_name) @_attr
      (quoted_attribute_value
        (attribute_value) @_type)))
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
      (quoted_attribute_value
        (attribute_value) @_type)))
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
  (#lua-match? @_attribute_name "^on%l+$")
  (#set! injection.language "javascript"))
