; This file is auto-generated. Do not edit.
; The grammar includes the line ending in each title. Match it for both LF and CRLF.
(section_heading
  (section_title) @_title
  (block) @injection.content
  (#match? @_title "^(SYNOPSIS|SYNTAX|SINTASSI|SKŁADNIA|СИНТАКСИС|書式)\\r?\\n$")
  ; a heuristic to determine if we should inject c
  (#match? @injection.content "^[\\t-\\r ]+#include")
  (#set! injection.language "c"))

(subsection_heading
  (subsection_title) @_title
  (block) @injection.content
  (#match? @_title "^Program source\\r?\\n$")
  (#set! injection.language "c"))
