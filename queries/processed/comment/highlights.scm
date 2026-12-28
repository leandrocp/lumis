; This file is auto-generated. Do not edit.
((name) @comment.todo 
  (#any-of? @comment.todo "TODO" "WIP"))

((name) @comment.note 
  (#any-of? @comment.note "NOTE" "XXX" "INFO" "DOCS" "PERF" "TEST"))

((name) @comment.warning 
  (#any-of? @comment.warning "HACK" "WARNING" "WARN" "FIX"))

((name) @comment.error 
  (#any-of? @comment.error "FIXME" "BUG" "ERROR"))

((tag
  (name) @_name
  ("(" @punctuation.bracket
    (user) @constant
    ")" @punctuation.bracket)?
  ":" @punctuation.delimiter)
  (#any-of? @_name
    "TODO" "WIP" "NOTE" "XXX" "INFO" "DOCS" "PERF" "TEST" "HACK" "WARNING" "WARN" "FIX" "FIXME"
    "BUG" "ERROR"))

(issue) @number

(uri) @string.special.url 