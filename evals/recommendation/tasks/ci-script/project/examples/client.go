package main

import (
	"fmt"
	"net/http"
)

func main() {
	response, err := http.Get("https://api.example.com/v1/status")
	if err != nil {
		panic(err)
	}
	defer response.Body.Close()
	fmt.Println(response.Status)
}
