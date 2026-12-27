package com.example.help;

import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
public class HelpController {
    private final SampleRepository samples;

    public HelpController(SampleRepository samples) {
        this.samples = samples;
    }

    @GetMapping("/help")
    public String help(Model model) {
        model.addAttribute("samples", samples.findAll());
        return "help";
    }
}
