import UIKit

final class OfflineView: UIView {
    var onRetry: (() -> Void)?
    var busy = false {
        didSet {
            button.isEnabled = !busy
            button.configuration?.showsActivityIndicator = busy
            button.configuration?.title = busy ? "Trying again" : "Try again"
        }
    }
    private let button = UIButton(type: .system)

    init() {
        super.init(frame: .zero)
        backgroundColor = .black
        let title = UILabel()
        title.text = "Can't reach Marathon"
        title.font = .preferredFont(forTextStyle: .title2)
        title.textColor = .white
        let text = UILabel()
        text.text = "Check the Wi-Fi or mobile data on this phone. It opens by itself once you are connected."
        text.font = .preferredFont(forTextStyle: .body)
        text.textColor = UIColor(white: 0.7, alpha: 1)
        for label in [title, text] {
            label.numberOfLines = 0
            label.textAlignment = .center
            label.adjustsFontForContentSizeCategory = true
        }
        var look = UIButton.Configuration.filled()
        look.title = "Try again"
        look.baseBackgroundColor = UIColor(red: 0xE8 / 255, green: 0x73 / 255, blue: 0x0A / 255, alpha: 1)
        look.baseForegroundColor = .black
        look.imagePadding = 8
        look.contentInsets = .init(top: 14, leading: 28, bottom: 14, trailing: 28)
        button.configuration = look
        button.addAction(UIAction { [weak self] _ in self?.onRetry?() }, for: .touchUpInside)

        let stack = UIStackView(arrangedSubviews: [title, text, button])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 14
        stack.setCustomSpacing(26, after: text)
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([stack.centerYAnchor.constraint(equalTo: centerYAnchor),
                                     stack.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 32),
                                     stack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -32)])
    }

    required init?(coder: NSCoder) { fatalError("not used") }
}
