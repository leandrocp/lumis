require "net/http"

response = Net::HTTP.get_response(URI("https://api.example.com/v1/status"))
puts response.code
