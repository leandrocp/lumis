; This file is auto-generated. Do not edit.
(section_heading
  (section_title) @_title
  (block) @injection.content
  (#any-of? @_title "SYNOPSIS" "SYNTAX" "SINTASSI" "SKŁADNIA" "СИНТАКСИС" "書式")
  ; a heuristic to determine if we should inject c
  (#match? @injection.content "^[\\t-\\r ]+#include")
  (#set! injection.language "c"))

(subsection_heading
  (subsection_title) @_title
  (block) @injection.content
  (#eq? @_title "Program source")
  (#set! injection.language "c"))